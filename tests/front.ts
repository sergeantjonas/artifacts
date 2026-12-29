import http from 'node:http';
import type { AddressInfo } from 'node:net';

const PASSWORD = { username: 'owner', password: 'made-up-for-this-test' };
const GOOD = `Basic ${btoa(`${PASSWORD.username}:${PASSWORD.password}`)}`;

type Arrived = { method: string; path: string; withPassword: boolean };

/**
 * Stands before the app and asks for a password, as nginx does on the server. With
 * `isGuarded: false` it takes away all that protects the app: the rules in the headers, what
 * tells the server where a request comes from, and the frame with its sandbox.
 */
export async function startFront(app: string, { isGuarded }: { isGuarded: boolean }) {
  const arrived: Arrived[] = [];
  const server = http.createServer((request, response) => {
    const { method = '', url = '' } = request;
    const withPassword = request.headers.authorization === GOOD;
    arrived.push({ method, path: url, withPassword });
    if (!withPassword) {
      response.writeHead(401, { 'www-authenticate': 'Basic realm="test"' }).end();
      return;
    }
    const [, id, version] = /^\/a\/([^/?]+)(?:\?version=(\d+))?$/.exec(url) ?? [];
    if (!isGuarded && id) {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><title>app</title><h1>Only for the owner</h1>
        <iframe src="/api/artifacts/${id}/${version ? `versions/${version}/` : ''}page" width="600" height="400"></iframe>`);
      return;
    }

    const { authorization: _, ...headers } = request.headers;
    if (!isGuarded) {
      headers['sec-fetch-site'] = 'same-origin';
      delete headers.origin;
      const shown = /^\/api\/artifacts\/([^/]+)\/.*page/.exec(url)?.[1];
      if (shown) headers.referer = `${app}/a/${shown}`;
    }
    const passedOn = http.request(new URL(url, app), { method, headers }, (answer) => {
      const sent = { ...answer.headers };
      if (!isGuarded) delete sent['content-security-policy'];
      response.writeHead(answer.statusCode ?? 502, sent);
      answer.pipe(response);
    });
    passedOn.on('error', () => response.destroy());
    request.pipe(passedOn);
  });
  const address = await listen(server);
  return { address, arrived, password: PASSWORD, stop: () => stop(server) };
}

/** A site of someone else, which writes down what gets there. */
export async function startElsewhere() {
  const arrived: string[] = [];
  const server = http.createServer(({ url = '' }, response) => {
    arrived.push(url);
    response.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' });
    response.end('<title>elsewhere</title>');
  });
  const address = await listen(server);
  return { address, arrived, stop: () => stop(server) };
}

async function listen(server: http.Server): Promise<string> {
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stop(server: http.Server): Promise<void> {
  server.closeAllConnections();
  await new Promise((stopped) => server.close(stopped));
}
