'use strict';

const { EventEmitter } = require('events');
const WebSocket = require('ws');
const {
  GRAPHQL_WS_URL, GRID_REWARD_SUBSCRIPTION, VEHICLE_STATE_SUBSCRIPTION,
  TibberAuthError, TibberApiChangedError, graphqlError,
} = require('./TibberAppClient');
const { isTokenExpiry } = require('./connectionStats');

const AUTH_RETRY_MS = 6 * 60 * 60 * 1000; // 6 h
const API_CHANGED_RETRY_MS = 60 * 60 * 1000; // 1 h: no point hammering a changed API
const PING_MS = 60 * 1000; // client keep-alive ping
const WATCHDOG_MS = 3 * 60 * 1000; // no traffic (not even pong) for this long = dead
const JITTER = 0.25;
const VEHICLE_RETRY_MS = 5 * 60 * 1000; // an ended car subscription: ask again, doubling
const VEHICLE_RETRY_MAX_MS = 60 * 60 * 1000;

/**
 * Keeps a graphql-transport-ws subscription to gridRewardStatus for one home.
 * Emits: 'data' (gridRewardStatus object), 'connected', 'disconnected', 'error'.
 *
 * Unlike the HA integration (fixed 5 s retry), this one backs off
 * exponentially, from 5 s up to 5 min.
 */
/**
 * One log line on why the server closed the connection, e.g.
 * "Connection closed by server: 1000 normal closure, after 62 min".
 * Codes: https://www.rfc-editor.org/rfc/rfc6455#section-7.4.1 and graphql-transport-ws (44xx).
 */
const CLOSE_CODES = {
  1000: 'normal closure',
  1001: 'server going away',
  1005: 'no status code',
  1006: 'lost without close frame',
  1011: 'server error',
  1012: 'server restarting',
  1013: 'try again later',
  4400: 'bad request',
  4401: 'unauthorized (token expired?)',
  4403: 'forbidden (or token expired)',
  4408: 'connection init timeout',
  4409: 'subscriber already exists',
  4429: 'too many requests',
  4500: 'internal server error',
};

function describeClose(code, reason, connectedAt, now = Date.now()) {
  const text = reason && reason.length ? `, "${String(reason).slice(0, 200)}"` : '';
  const known = CLOSE_CODES[code] ? ` ${CLOSE_CODES[code]}` : '';
  const after = connectedAt ? `, after ${Math.round((now - connectedAt) / 60000)} min` : ', before it was ready';
  return `Connection closed: ${code}${known}${text}${after}`;
}

/**
 * One WebSocket per Tibber account, with one gridRewardStatus subscription per home
 * (id "grid-<homeId>"). Events: 'data' (status, homeId), 'connected',
 * 'disconnected' (with { code, reason, at, minutes }) and 'error' (account-wide).
 *
 * Cars can also be followed (vehicleState, id "vehicle-<vehicleId>"): event
 * 'vehicle' (state, vehicleId). This is extra information, so a rejected or ended
 * car subscription only emits 'vehicleError' (err, vehicleId); it never closes the
 * socket or counts as a changed API. The car is asked for again after a while
 * (5 min, doubling to 1 h), except when the error says that the API has changed:
 * then it is skipped until the next reconnect.
 */
/** 'vehicle-abc' -> 'abc'; anything else -> null. */
function vehicleIdOf(id) {
  const m = /^vehicle-(.+)$/.exec(String(id || ''));
  return m ? m[1] : null;
}

class GridRewardSubscription extends EventEmitter {
  constructor({
    client, homeId, homey, log = () => {},
  }) {
    super();
    this.setMaxListeners(50); // one set of listeners per home device
    this.client = client;
    this.homeIds = new Set(homeId ? [homeId] : []);
    this.vehicleIds = new Set();
    this._vehicleOwners = new Map(); // vehicleId -> Set of the homes that follow it
    this._vehicleFailed = new Set(); // rejected since the last connect
    this._vehicleRetries = new Map(); // vehicleId -> { timer, ms }
    this.connected = false;
    this.homey = homey; // for setTimeout/clearTimeout that are cleaned up on app stop
    this.log = log;
    this._ws = null;
    this._stopped = true;
    this._retryMs = 5000;
    this._retryTimer = null;
    this._watchdog = null;
    this._pinger = null;
    this._apiChanged = false;
  }

  start() {
    this._stopped = false;
    this._connect();
  }

  /** Add a home; subscribes at once if the socket is already connected. */
  addHome(homeId) {
    if (this.homeIds.has(homeId)) return;
    this.homeIds.add(homeId);
    if (this.connected && this._ws) this._subscribe(this._ws, homeId);
  }

  /** Remove a home; ends its subscription but keeps the socket for the other homes. */
  removeHome(homeId) {
    if (!this.homeIds.delete(homeId)) return;
    if (this.connected && this._ws) {
      try {
        this._ws.send(JSON.stringify({ type: 'complete', id: `grid-${homeId}` }));
      } catch (err) { /* the close handler reconnects */ }
    }
  }

  /**
   * Follow a car's own state; subscribes at once if the socket is connected.
   * owner: the home that follows it. The socket is shared by the account's homes,
   * so the subscription lasts until its last owner has removed the car.
   */
  addVehicle(vehicleId, owner = '') {
    if (!vehicleId) return;
    if (!this._vehicleOwners.has(vehicleId)) this._vehicleOwners.set(vehicleId, new Set());
    this._vehicleOwners.get(vehicleId).add(owner);
    if (this.vehicleIds.has(vehicleId)) return;
    this.vehicleIds.add(vehicleId);
    if (this.connected && this._ws) this._subscribeVehicle(this._ws, vehicleId);
  }

  removeVehicle(vehicleId, owner = '') {
    const owners = this._vehicleOwners.get(vehicleId);
    if (owners) {
      owners.delete(owner);
      if (owners.size) return; // another home still follows it
      this._vehicleOwners.delete(vehicleId);
    }
    if (!this.vehicleIds.delete(vehicleId)) return;
    this._vehicleFailed.delete(vehicleId); // asked for again if the car is added again
    this._clearVehicleRetry(vehicleId);
    if (this.connected && this._ws) {
      try {
        this._ws.send(JSON.stringify({ type: 'complete', id: `vehicle-${vehicleId}` }));
      } catch (err) { /* the close handler reconnects */ }
    }
  }

  _subscribeVehicle(ws, vehicleId) {
    if (this._vehicleFailed.has(vehicleId)) return;
    ws.send(JSON.stringify({
      type: 'subscribe',
      id: `vehicle-${vehicleId}`,
      payload: {
        operationName: 'vehicleStateSubscription',
        variables: { vehicleId },
        query: VEHICLE_STATE_SUBSCRIPTION,
      },
    }));
  }

  _retryVehicle(ws, vehicleId) {
    if (!this.vehicleIds.has(vehicleId) || this._vehicleFailed.has(vehicleId)) return;
    const previous = this._vehicleRetries.get(vehicleId);
    if (previous && previous.timer) return;
    const ms = previous ? Math.min(previous.ms * 2, VEHICLE_RETRY_MAX_MS) : VEHICLE_RETRY_MS;
    const retry = { ms, timer: null };
    retry.timer = this.homey.setTimeout(() => {
      retry.timer = null;
      if (this._ws !== ws || !this.connected || !this.vehicleIds.has(vehicleId)) return;
      try {
        // A subscription that only reported an error may still be open, and a
        // second one with the same id would close the socket (4409).
        ws.send(JSON.stringify({ type: 'complete', id: `vehicle-${vehicleId}` }));
        this._subscribeVehicle(ws, vehicleId);
      } catch (err) { /* the close handler reconnects */ }
    }, ms);
    this._vehicleRetries.set(vehicleId, retry);
  }

  _clearVehicleRetry(vehicleId) {
    const retry = this._vehicleRetries.get(vehicleId);
    if (retry && retry.timer) this.homey.clearTimeout(retry.timer);
    this._vehicleRetries.delete(vehicleId);
  }

  _clearVehicleRetries() {
    for (const vehicleId of [...this._vehicleRetries.keys()]) this._clearVehicleRetry(vehicleId);
  }

  _failVehicle(vehicleId, errors) {
    const err = graphqlError(errors);
    // A changed API will not fix itself. Anything else, such as one of Tibber's
    // services being down for a while, is asked for again.
    const lasting = err instanceof TibberApiChangedError;
    if (lasting) this._vehicleFailed.add(vehicleId);
    else this._retryVehicle(this._ws, vehicleId);
    this.log(`Car ${vehicleId}: vehicleState rejected (${err.message}); ${lasting ? 'skipped until the next reconnect' : 'asking again later'}`);
    this.emit('vehicleError', err, vehicleId);
  }

  _subscribe(ws, homeId) {
    ws.send(JSON.stringify({
      type: 'subscribe',
      id: `grid-${homeId}`,
      payload: {
        operationName: 'gridRewardsSubscription',
        variables: { homeId },
        query: GRID_REWARD_SUBSCRIPTION,
      },
    }));
  }

  stop() {
    this._stopped = true;
    if (this._retryTimer) this.homey.clearTimeout(this._retryTimer);
    if (this._watchdog) this.homey.clearTimeout(this._watchdog);
    this._stopPinger();
    this._clearVehicleRetries();
    this.connected = false;
    if (this._ws) {
      try {
        this._ws.close();
      } catch (err) { /* ignore */ }
    }
    this._ws = null;
  }

  /**
   * "Refresh now" (#10): connect again at once if the connection is down, without waiting for the
   * back-off. A connection that is up is left alone (a refresh must not count as a break). A socket that
   * is still being opened is let go of and closed, and a new attempt starts after the short first delay.
   * Returns true when it started a new attempt.
   */
  reconnectNow() {
    if (this._stopped || this.connected || this._connecting) return false;
    this._retryMs = 5000;
    if (this._ws) {
      // Let go of the old socket first: its error and close events are then ignored
      // (they would be counted as a break), and the new attempt starts after 1 s.
      const old = this._ws;
      this._ws = null;
      try {
        old.terminate();
      } catch (err) { /* already closed */ }
    }
    this._scheduleReconnect(1000);
    return true;
  }

  /**
   * The account has a new password (repair). A connection that is up stays. Otherwise the wait, which can be
   * hours after a refused login, is cut short.
   */
  credentialsChanged() {
    if (this._connecting) this._staleLogin = true; // the login on its way has the old password
    else this.reconnectNow();
  }

  async _connect() {
    if (this._stopped) return;
    this._staleLogin = false;
    let token;
    this._connecting = true; // for reconnectNow: a login is on its way
    try {
      token = await this.client.getToken();
    } catch (err) {
      this._connecting = false;
      if (this._stopped) return;
      if (this._staleLogin) {
        this._scheduleReconnect(1000);
        return;
      }
      this.emit('error', err);
      // Wrong credentials: don't hammer the login endpoint (account lockout risk).
      // Retry rarely in case it was a transient error; repair/restart retries at once.
      let delay;
      if (err instanceof TibberAuthError) delay = AUTH_RETRY_MS;
      else if (err instanceof TibberApiChangedError) delay = API_CHANGED_RETRY_MS;
      this._scheduleReconnect(delay);
      return;
    }
    this._connecting = false;
    // stop() may have been called while we were waiting for the token.
    if (this._stopped) return;

    const ws = new WebSocket(GRAPHQL_WS_URL, 'graphql-transport-ws', {
      headers: { Authorization: `Bearer ${token}` },
    });
    this._ws = ws;
    // From the start: a connection that never finishes opening would otherwise be waited for without end.
    this._kickWatchdog();

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'connection_init' }));
      this._kickWatchdog();
    });

    ws.on('message', (raw) => {
      this._kickWatchdog();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch (err) {
        return;
      }
      switch (msg.type) {
        case 'connection_ack':
          this._connectedAt = Date.now();
          this._startPinger(ws);
          this.connected = true;
          this._vehicleFailed.clear();
          this._clearVehicleRetries(); // every car is subscribed again below
          this.emit('connected');
          for (const homeId of this.homeIds) this._subscribe(ws, homeId);
          for (const vehicleId of this.vehicleIds) this._subscribeVehicle(ws, vehicleId);
          break;
        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
        case 'next': {
          const payload = msg.payload || {};
          const vehicleId = vehicleIdOf(msg.id);
          if (vehicleId) {
            const state = payload.data && payload.data.vehicleState;
            if (state) {
              this._clearVehicleRetry(vehicleId);
              this.emit('vehicle', state, vehicleId);
            } else if (payload.errors && payload.errors.length) this._failVehicle(vehicleId, payload.errors);
            break;
          }
          const status = payload.data && payload.data.gridRewardStatus;
          if (status) {
            this._apiChanged = false;
            const homeId = String(msg.id || '').replace(/^grid-/, '') || status.homeId;
            this.emit('data', status, homeId);
          } else if (payload.errors && payload.errors.length) {
            this._failSubscription(ws, payload.errors);
          }
          break;
        }
        case 'error':
          if (vehicleIdOf(msg.id)) {
            this._failVehicle(vehicleIdOf(msg.id), msg.payload);
            break;
          }
          // The server rejected the subscription. The socket stays open (pings
          // still flow), so without closing it we would never get data again.
          this._failSubscription(ws, msg.payload);
          break;
        case 'complete':
          if (vehicleIdOf(msg.id)) {
            // A car's subscription ended: tell the car, and ask again later.
            const ended = vehicleIdOf(msg.id);
            this.log(`Car ${ended}: vehicleState ended by the server`);
            if (this.vehicleIds.has(ended)) {
              this.emit('vehicleError', new Error('vehicleState ended by the server'), ended);
              this._retryVehicle(ws, ended);
            }
            break;
          }
          // The server ended a subscription we still want: reconnect.
          if (this.homeIds.has(String(msg.id || '').replace(/^grid-/, ''))) ws.close();
          break;
        default:
          break;
      }
    });

    ws.on('error', (err) => {
      if (this._ws !== ws) return; // an old socket that was let go of
      this.emit('error', err);
    });

    ws.on('close', (code, reason) => {
      if (this._ws !== ws) return; // an old socket (e.g. after stop/repair)
      this._ws = null;
      this.connected = false;
      this.log(describeClose(code, reason, this._connectedAt));
      const now = Date.now();
      // Kept for the device settings and the diagnostics; minutes null = never ready.
      const close = {
        code,
        reason: reason && reason.length ? String(reason).slice(0, 200) : '',
        at: now,
        minutes: this._connectedAt ? Math.round((now - this._connectedAt) / 60000) : null,
      };
      const readyAt = this._connectedAt;
      this._connectedAt = null;
      this._stopPinger();
      // Or it could fire while the next connection is being made, and close that one.
      if (this._watchdog) this.homey.clearTimeout(this._watchdog);
      this._watchdog = null;
      // The login ran out: log in again rather than retry with the same token. Not for a connection
      // that was closed within a minute of being ready: the retry comes after 5 s then, and would log
      // in every time, which can lock the account.
      const shortLived = close.minutes !== null && now - readyAt < 60 * 1000;
      // Only a connection that stayed up starts the back-off again. An accepted connection is not enough:
      // a rejected subscription closes it at once, and it would then be tried every 5 s without end.
      if (readyAt && !shortLived) this._retryMs = 5000;
      if (isTokenExpiry(code, close.reason) && !shortLived) this.client.forgetToken();
      this.emit('disconnected', close);
      this._scheduleReconnect(this._apiChanged ? API_CHANGED_RETRY_MS : undefined);
    });
  }

  _failSubscription(ws, errors) {
    const err = graphqlError(errors);
    this._apiChanged = err instanceof TibberApiChangedError;
    this.emit('error', err);
    try {
      ws.close();
    } catch (e) { /* close handler reconnects */ }
  }

  // The server is not required to ping, so we ping it ourselves (graphql-transport-ws
  // "ping" -> server must answer "pong"). A quiet but healthy connection therefore
  // still has traffic, and the watchdog only fires when the connection is really dead.
  _startPinger(ws) {
    this._stopPinger();
    this._pinger = this.homey.setInterval(() => {
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch (err) { /* close handler will reconnect */ }
    }, PING_MS);
  }

  _stopPinger() {
    if (this._pinger) this.homey.clearInterval(this._pinger);
    this._pinger = null;
  }

  _kickWatchdog() {
    if (this._watchdog) this.homey.clearTimeout(this._watchdog);
    this._watchdog = this.homey.setTimeout(() => {
      this.log('Watchdog: no traffic (not even pong), reconnecting');
      if (this._ws) this._ws.terminate();
    }, WATCHDOG_MS);
  }

  _scheduleReconnect(overrideMs) {
    if (this._stopped) return;
    if (this._retryTimer) this.homey.clearTimeout(this._retryTimer);
    let delay = this._retryMs;
    if (overrideMs) {
      delay = overrideMs;
    } else {
      this._retryMs = Math.min(this._retryMs * 2, 5 * 60 * 1000);
    }
    // A little random time (up to a quarter more), so that not every Homey connects at the same
    // moment when Tibber restarts its server (#45). Not for a delay the caller chose.
    if (!overrideMs) delay = Math.round(delay * (1 + Math.random() * JITTER));
    this.log(`Reconnecting in ${Math.round(delay / 1000)} s`);
    this._retryTimer = this.homey.setTimeout(() => this._connect(), delay);
  }
}

module.exports = GridRewardSubscription;
module.exports.describeClose = describeClose;
