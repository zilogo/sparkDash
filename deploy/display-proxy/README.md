# Display proxy: a read-only, token-free front door for `/display`

sparkDash has one all-powerful token, so a wall display cannot hold it. `display-proxy.mjs` runs next to
sparkDash (own port, default **5556**), keeps the token on the server and lets a browser see only:

- `/display` and the static files it loads (`/assets/`, `/icons/`, `manifest`, `sw.js`);
- the GET endpoints the board reads: `/api/alerts`, `/api/events`, `/api/fleet-energy`,
  `/api/fleet-energy/history`, `/api/llm-token-totals/history`, `/api/site-gateways`;
- `/ws`, the live snapshot (one upstream socket is shared by every viewer).

Everything else is refused: other methods get `405`, other API paths `404`, other pages redirect to `/display`.
Fields the board never draws (unit IPs, conversations, API-key ports, gateway URLs) are removed on the way through.

## Install (on the sparkDash host)

```sh
install -d /opt/sparkdash/display-proxy
install -m 644 display-proxy.mjs sanitize.mjs /opt/sparkdash/display-proxy/
install -m 644 sparkdash-display.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now sparkdash-display
```

It reads `SPARKDASH_TOKEN` from `/etc/sparkdash.env` (the same file sparkdash.service uses) and needs the `ws`
package from `/opt/sparkdash/app/node_modules` (`NODE_PATH` in the unit). Change the token in that file and restart
both services; the proxy never writes it anywhere.

## Who can open it

Anyone who can reach the port. It is not a login. Bind it to a narrower address with `DISPLAY_HOST` (for example
the Tailscale address) or firewall it if that is not what you want.

## Tests

`node --test deploy/display-proxy/sanitize.test.mjs`
