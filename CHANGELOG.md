# Changelog

## 2.1.3

Security release: update as soon as you can, above all if Lab Dash can be reached from the internet.

### Security
- **Anyone could become the admin and delete all accounts** by making `users.json` unreadable. An unreadable file no longer counts as having no accounts. (GHSA-rqhj-f28m-w8f2)
- **Anyone could create an account, and with it change and delete notes.** Signing up now only works while there is no account, and only admins can edit notes. (GHSA-493m-xmr8-xcmg, GHSA-58g9-9vj8-m8f6)
- **Notes in an admin-only widget could be read without logging in.** Visitors now only get notes when a Notes widget is visible to them. All Notes widgets share the same notes, so one public widget makes them all public. (GHSA-cj5g-6x45-9rq7, GHSA-2xm5-v2wg-cmwj)
- **`GET /api/system` described the host to anyone.** It now needs an admin login, also in scripts. Widgets work as before. (GHSA-pqw3-vc77-vq8x)
- **`GET /api/health/ip` gave the server's public and local IP address to anyone.** Visitors now only get the addresses that Settings is set to show.
- **A download with a crafted name could run code in an admin's browser** through the title of the *Remove* dialog. (GHSA-vpjj-4mcv-xh9x)

### Fixed
- **Memory grew until Lab Dash was killed** when health checks contacted sites that redirect, such as Gmail. Checks now only read the status, not the page. (#202)
- **A health check turned off in one layout kept running** because of the shortcut's copy in the other. Changing a health check now applies to the desktop and the mobile layout. (#202)

## 2.1.2

### Added
- **Vestigo widget**: hours played this week and in total, number of games, current streak and the last game played, from a [Vestigo](https://github.com/cmgfender/playtracker) video game tracker. If Vestigo has a password, add a read-only API token from its *Settings > TV, calendar & API tokens*.

### Changed
- **Uptime widget follows the dashboard**: it lists the services of the layout in view, in the order of their shortcuts. Pick another order with *Sort By* in the widget's settings.

### Fixed
- Shortcuts inside a group could not be edited.
- Changes typed in *Edit Page* or a grouped shortcut's dialog were lost when the dashboard updated in the background.

## 2.1.1

### Added
- **Log file that survives restarts**: `logs/lab-dash.log` in the config folder, about 10 MB at most. Change the limit with `LOG_MAX_SIZE_MB`, or set it to `0` to turn the file off. See [Logs](README.md#logs).

### Fixed
- **"Too many requests" errors that locked you out of the dashboard** when the icon of a Sonarr, Radarr, Overseerr or Jellyseerr widget failed to load.

## 2.1.0

### Added
- **Uptime monitoring**: services are checked around the clock, every 30 seconds by default, even with the dashboard closed. Click a status dot for recent checks, uptime and response time.
- **Uptime widget**: lists every monitored service with its state, uptime and response time.
- **Notifications when a service goes down or comes back**: tick *Notify on Status Change* on a shortcut, then turn them on per device under *Settings > Notifications* (admins only). Push notifications need HTTPS, and on iPhone and iPad iOS/iPadOS 16.4 or later with Lab Dash on the Home Screen. See [Push notifications](README.md#push-notifications).
- **Disable the health check of a shortcut**: set *Health Check Type* to *Disabled*.
- **AMD GPU in System Monitor**: usage, temperature, VRAM and fan speed.
- A Discord server for the community: https://discord.zen-labs.org

### Changed
- Two new files next to `config.json` to include in backups: `monitor-state.json` (uptime history) and `push.json` (subscribed devices).
- Widgets show skeletons instead of spinners while loading.

### Fixed
- System Information showed the OS of the container instead of the host. **Needs a compose file change**, unless you mount the Docker socket or use the Helm chart: add `- /etc/os-release:/host/etc/os-release:ro` to the volumes.
