# Lab Dash
This is an open-source user interface designed to be your internally hosted homepage for your homelab/server. 

[![Discord](https://img.shields.io/badge/Discord-Join%20the%20community-5865F2?logo=discord&logoColor=white)](https://discord.zen-labs.org)

<img width="1912" alt="Screenshot 2025-05-08 at 8 58 34 PM" src="https://github.com/user-attachments/assets/55ae6a22-33e3-40ab-b1e2-a8deeaa5239b" />


# Features
Lab Dash features a customizable grid layout where you can add various widgets:
- Shortcuts to your tools/services
- System information
- Service health checks, uptime history and notifications when a service goes down
- Custom widgets and more

Widgets update live: the server pushes new data to every open tab over a single WebSocket connection, and shares one request to each of your services between all viewers.

### Customization
You can easily customize your dashboard by:
- Dragging and reordering
- Changing the background image
- Adding custom search providers
- Custom title and tab name

### Privacy & Data Control
You have complete control over your data and dashboard configuration.
- All data is stored & used on your own device
- Sensitive data is encrypted locally using [AES-256-CBC](https://www.kiteworks.com/risk-compliance-glossary/aes-256-encryption/)
- Only administrator accounts can make changes
- Visitors who are not logged in do not see widgets and pages marked admin-only. Notes are shared by all Notes widgets, so mark every Notes widget admin-only to keep them private
- Configurations can be easily backed up and restored

# Installation
This only requires docker to be installed. [Install Docker](https://docs.docker.com/engine/install/). Run using `docker compose`
```yaml
---
services:
  lab-dash:
      container_name: lab-dash
      image: ghcr.io/anthonygress/lab-dash:latest
      privileged: true
      #network_mode: host # for monitoring network usage stats. run `sudo ufw allow 2022/tcp` on ubuntu to allow access through firewall
      ports:
        - 2022:2022
      environment:
        - SECRET=YOUR_SECRET_KEY # required: replace with a random string of at least 32 characters.
        # Lab Dash does not start with this placeholder. Run `openssl rand -base64 32` to generate a key
      volumes:
        - /sys:/sys:ro
        - /etc/os-release:/host/etc/os-release:ro # shows the host's OS in System Monitor instead of the container's
        - /docker/lab-dash/config:/config
        - /docker/lab-dash/uploads:/app/public/uploads
        - /var/run/docker.sock:/var/run/docker.sock
      restart: unless-stopped
```

> [!IMPORTANT]
> `SECRET` is required. It signs logins and encrypts the passwords and API keys of your widgets, so Lab Dash does not start without it or with the `YOUR_SECRET_KEY` placeholder, and it warns when the value is shorter than 32 characters. Set it once and keep it. If you change it later, saved widget credentials have to be entered again.

### Environment variables
| Variable | Purpose |
| --- | --- |
| `SECRET` | Required. Random string of at least 32 characters, see above |
| `PORT` | Port the server listens on (default `2022`) |
| `ALLOWED_ORIGINS` | Optional. Comma-separated origins (for example `https://dash.example.com`) allowed to log in, make changes and open the live connection when your reverse proxy does not pass the original host name through |
| `VERIFY_CERTIFICATES` | Optional. Set to `true` to check the HTTPS certificates of the services your widgets and status checks connect to. Off by default, because services on a home network often use self-signed certificates. To trust your own certificate authority, also point Node's `NODE_EXTRA_CA_CERTS` at its certificate file |
| `VAPID_SUBJECT` | Optional. Contact address (`mailto:you@example.com` or an `https://` URL) sent to the browser vendors' push services with every notification, so they can reach whoever runs the server. Defaults to the address you open Lab Dash on, as `https://your-host-name` |
| `PUSH_ALLOWED_HOSTS` | Optional. Comma-separated host names of additional push services a browser may subscribe with. The services of Chrome, Edge, Firefox and Safari are accepted without it |
| `UPLOAD_DIRECTORY` | Optional. Folder for uploaded icons and backgrounds (default `public/uploads` inside the app folder, which the compose file mounts) |
| `LOG_MAX_SIZE_MB` | Optional. Size in MB at which the log file in the config folder starts over, keeping the previous one as `lab-dash.log.1` (default `5`). `0` turns the log file off. See [Logs](#logs) |

# Usage
Lab Dash can aslo be accessed from any web browser via 
- `http://localhost:2022` on the device running the container
- `192.168.x.x:2022` on local network  
- `www.your-homepage.com` using your custom domain name

Lab Dash can also be installed as an app on your computer/phone as a PWA (Progressive Web App):
- Using Google Chrome on Mac/Windows/Android/Linux
- Using Safari on iOS/iPad OS via the share menu > add to homscreen
  
<img width="391" alt="Screenshot 2025-03-24 at 12 13 07 AM" src="https://github.com/user-attachments/assets/2b6ec3b4-5cda-4cd0-b8aa-70185477b633" />  


> [!IMPORTANT]  
> You should assign a static IP address for you server so any LAN/WAN device can access the Lab Dash instance.

Simply copy/download the [docker-compose.yml](docker-compose.yml) or add it to an existing docker-compose file.


## Using a reverse proxy
Live widget data needs a WebSocket connection to `/api/ws`, on the same host and port as the rest of the app. If widgets stay empty and the dashboard shows "Live updates are unavailable", your proxy is not forwarding it.

Lab Dash accepts logins, changes and the live connection only from pages served from its own address, so another website cannot act with your login. It works by IP address or host name, over HTTP or HTTPS, on any port, with nothing to set up. Behind a proxy it learns its public address from the `Host` or `X-Forwarded-Host` header, so the proxy has to pass the original host name through. If logging in or saving answers `403`, it does not: fix the proxy, or list the address in `ALLOWED_ORIGINS`.

- **Nginx Proxy Manager**: turn on *Websockets Support* for the proxy host
- **Caddy, Traefik**: works without extra settings
- **nginx**: forward the upgrade headers and the original host

```nginx
location / {
    proxy_pass http://127.0.0.1:2022;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

## System Monitor
- **Host OS**: Lab Dash runs in a container, so the OS it sees is the container's own (Debian). To show the OS of your server in the System Information dialog, it reads the host's `/etc/os-release`, mounted at `/host/etc/os-release` as in the compose file above. Without that mount it asks Docker through `/var/run/docker.sock`. If neither is mounted, the container's OS is shown.
- **AMD GPU**: the *GPU Usage* and *GPU Temperature* gauges, and the VRAM temperature, VRAM usage and fan speed in the System Information dialog, are read from the `amdgpu` driver through the `/sys` mount. Nothing else has to be set up. Graphics cards from other vendors are not supported yet.

## App shortcut health checks
A shortcut with an `http(s)` URL shows a dot for whether its service answers. Lab Dash requests the shortcut's URL, or the health check URL or ping host you set instead. To turn the check off for a shortcut, edit it and set **Health Check Type** to **Disabled**: the dot is hidden and Lab Dash no longer contacts the service.

## Uptime monitoring and notifications
Lab Dash checks every shortcut that has a health check around the clock, whether or not a dashboard is open.

- **How often**: every 30 seconds. A service that stops answering turns amber and is checked again every 10 seconds. It counts as down, and its dot turns red, when 2 more checks fail too, so a single slow answer does not raise an alarm. Both numbers can be changed under **Settings > Notifications**.
- **History**: click a status dot for the recent checks, the uptime over 24 hours and 30 days, and the response time. The **Uptime** widget shows the same for all services at once. History is kept in `monitor-state.json` next to `config.json`.
- **Notifications**: edit a shortcut and tick **Notify on Status Change**. While a dashboard is open, a message appears when that service goes down or comes back. Services that fail together are reported in one message.

### Push notifications
Push notifications reach a browser or the installed app while Lab Dash is closed. Turn them on per device under **Settings > Notifications > Turn On Notifications**, then use **Send Test Notification** to check that they arrive.

#### Requirements
| Requirement | Details |
| --- | --- |
| **HTTPS** | Browsers only allow push on pages opened over `https://`. Opened as `http://192.168.x.x:2022` or `http://my-server:2022` there is no push, on any device or browser. The one exception is `http://localhost` in a browser on the machine that runs Lab Dash |
| **A certificate the device trusts** | A certificate from a public authority such as Let's Encrypt works everywhere. A self-signed certificate, or one from your own authority, only works on devices where it is installed and trusted |
| **Internet access for the server** | Lab Dash hands each notification to the push service of the browser's vendor (Google, Mozilla, Apple or Microsoft), so the server must be able to make outgoing HTTPS connections. Nothing has to be opened for incoming connections |
| **Internet access for the device** | The device receives the notification from that same push service, also when it is on the same network as the server |
| **A supported browser** | Chrome, Edge, Firefox, and Safari on macOS 13 or later. In Brave, first turn on *Use Google services for push messaging* under `brave://settings/privacy` |
| **iPhone and iPad** | iOS/iPadOS 16.4 or later, and Lab Dash must be [installed to the Home Screen](#usage) and opened from there. A Safari tab cannot receive push |
| **Notifications allowed** | In the browser for this site, and in the operating system for the browser or the installed app. Do Not Disturb and Focus modes hold them back |
| **An admin account** | Notifications are turned on in Settings, which only admins can open |

Without HTTPS everything else still works: the status dots, the uptime history, the Uptime widget and the messages inside an open dashboard. **Settings > Notifications** says which of the requirements a device is missing.

#### Getting HTTPS
A phone cannot use the `localhost` exception: on a phone, `localhost` is the phone itself. Any of these gives every device an `https://` address:

- **A reverse proxy with a certificate**, such as Caddy, Nginx Proxy Manager or Traefik, see [Using a reverse proxy](#using-a-reverse-proxy). With Let's Encrypt's DNS challenge the host name does not have to be reachable from the internet.
- **Tailscale** (`tailscale serve`) or a **Cloudflare Tunnel**, which come with a certificate and need no open ports.
- **Your own certificate authority**, installed on each device. On iOS it must also be switched on under *Settings > General > About > Certificate Trust Settings*.

#### Good to know
- Each device is subscribed for the account that is logged in, and unsubscribed when that account logs out. An account only hears about services it can see.
- Notifications are encrypted between Lab Dash and the device: the push service cannot read which service went down. With every notification it is given a contact address for whoever runs the server, by default the address you open Lab Dash on (`https://your-host-name`). Set `VAPID_SUBJECT` to choose another.
- With a dashboard open you get both the message in the dashboard and the push notification: browsers require every push to be shown.
- A service that comes back replaces its "down" notification instead of adding a second one, and a push service keeps a notification for a device that is switched off for up to an hour.
- The server's key and the list of devices are kept in `push.json` next to `config.json`. Keep it with your config when you move or back up Lab Dash. If it is lost, or `SECRET` changes, turn notifications on again on each device.

## Disabling a media server user for a while
On a Jellyfin or Emby widget, an admin can open the ⋮ menu of a session and disable the user behind it for 1 hour, 6 hours, 12 hours, 1 day or 1 week.

- The user is signed out of the media server on every device and cannot sign in until the time is up. Afterwards they have to sign in again.
- Whoever is disabled is listed in the widget with the time left and a **Restore** button, which gives access back at once.
- Lab Dash keeps the time itself, in `media-disabled-users.json` next to `config.json`. If Lab Dash is not running when the time is up, access comes back when it starts again.
- The API key of the widget needs administrator rights on the media server. Keys created in the Jellyfin or Emby dashboard have them. Administrators of the media server cannot be disabled.
- Not available for Plex: a Plex server has no switch to lock a user out.

## Logs
Everything Lab Dash logs is also written to `logs/lab-dash.log` in the config folder, `/docker/lab-dash/config/logs/lab-dash.log` with the compose file above. Each line starts with the time (UTC) and level, and each start of Lab Dash begins with `----- Lab Dash starting -----`. Because the config folder is mounted from the host, the log is kept when the container restarts or is recreated, so it still holds why the last run stopped, including a failed start such as a missing `SECRET` and the stack of a crash.

- When the log reaches 5 MB it is renamed to `lab-dash.log.1`, replacing the one before, and a new log is started. Logs take at most about twice the limit on disk. Set `LOG_MAX_SIZE_MB` to change the limit, or to `0` to log only to the console.
- `docker logs lab-dash` shows the same messages, for the current container only.
- Logs can name the addresses of your services and of the devices that open the dashboard. Read them through before attaching them to a bug report.
- If the config folder cannot be written, Lab Dash logs to the console only and says so at start.
- If you mount only `config.json` instead of the whole folder, the log survives restarts but not recreating the container. Mount the folder, as the compose file does, to keep it.

## Running Docker compose file

```bash
docker compose up -d
```

This docker container will restart automatically after reboots unless it was manually stopped. This is designed to be run on your hosting server.

## Stopping this docker container
1. Navigate to the directory that this docker compose file is in
2. Run: `docker compose down`

# Local Development
The backend needs a `SECRET` of its own, read from `backend/.env`. Create it once:
```
echo "SECRET=$(openssl rand -base64 32)" > backend/.env
```

```
npm install
npm run dev
```
The frontend runs on port 2022 and the backend on 2023. If 2023 is taken, the backend moves to the next free port and the frontend follows it. To start somewhere else: `PORT=3001 npm run dev`.

### Tests
Both suites, from the repository root:
```
npm test
```
One side at a time with `npm run test:backend` or `npm run test:frontend`. Each package also has `npm run test:watch`.

- `backend/test/` uses the Node test runner. `unit/` covers crypto, the config store, request tracking, poller naming, the certificate setting, file helpers, saving files in one step, the AMD GPU reader, host OS detection and the uptime monitor, `api/` every HTTP route (auth, config, notes, uploads, app icons, system, health, timezone, push subscriptions, rate limits), the access rules and the origin check, `realtime/` the WebSocket gateway and poller hub, and `integrations/` each service family (Sonarr/Radarr, Jellyfin/Plex/Jellyseerr, DNS blockers, download clients) against fake servers. `helpers/` holds the shared fixture config, HTTP and session helpers. Tests never touch the real config, users or uploads: the fixture points them at a temp folder.
- `frontend/test/` uses Vitest with two projects. `unit/`, `realtime/` and `hooks/` run in Node (the dashboard grid, utilities, the shared socket client, the live-data hook). `components/` renders every React component in jsdom with the API and the socket replaced (`test/components/setup.ts`) and the app's providers around it (`test/components/render.tsx`). `npx vitest run --project components` runs just those.

The deploy workflows run both suites before the Docker image is built, and pull requests run them in `quality-check`.

### Changelog
Note what you change in [CHANGELOG.md](CHANGELOG.md), under the heading of the version in `package.json`. When `main` is deployed, that section becomes the notes of the version's GitHub release, which the app shows under Release Notes. `npm run release:notes` prints what will be published.

# Updating
### Portainer
- Navigate to stacks
- Click on the `lab-dash` stack
- Click Editor tab at the top
- Click Update the stack
- Enable Re-pull image and redploy toggle
- Click Update

### Docker CLI:
- `cd /directory_of_compose_yaml`
- `docker compose down`
- `docker compose pull`
- `docker compose up -d`

### Upgrading to 1.4
- `SECRET` is now required. Lab Dash no longer falls back to a built-in value and does not start when `SECRET` is missing or still set to `YOUR_SECRET_KEY`. If your install ran that way, set a value of your own (`openssl rand -base64 32`) and enter the passwords and API keys of your widgets again: they were encrypted with a value anyone could look up.
- Everyone has to log in again once after the upgrade.
- Widgets now receive their data over a WebSocket. Behind a reverse proxy, see [Using a reverse proxy](#using-a-reverse-proxy).
- Logins and changes are only accepted from the dashboard's own pages, and other websites can no longer read the API with your login. Access by IP address or through a reverse proxy that passes the host name on works as before. If logging in or saving answers `403` behind a proxy, see [Using a reverse proxy](#using-a-reverse-proxy).
- The backend routes that passed requests through to your services (`/api/radarr`, `/api/sonarr`, `/api/jellyfin`, `/api/jellyseerr`, `/api/qbittorrent`, `/api/deluge`, `/api/transmission`, `/api/sabnzbd`, `/api/nzbget`, `/api/pihole`, `/api/adguard`, `/api/weather`) and the `/api/health?url=` checker were removed. Several of them worked without logging in. Scripts that called them will get a 404.
- Visitors who are not logged in can still see widgets that are not marked admin-only, but only an admin can act on them: pausing downloads, removing queue items, disabling DNS blocking, creating or approving media requests.

# Community
Questions, ideas or want to show off your dashboard? Join the [Lab Dash Discord](https://discord.zen-labs.org).

# Contributing
Contributions to Lab Dash are welcome! Please follow these guidelines:

- **One feature per PR** - Keep pull requests focused on a single feature or fix
- **Review AI-generated code** - If using AI tools, all code must be thoroughly reviewed and tested before submitting
- **Maintain consistency** - New code must align with the app's existing style, theme, and overall user experience

# Disclaimer
This code is provided for informational and educational purposes only. I am not associated with any of the services/applications mentioned in this project.
