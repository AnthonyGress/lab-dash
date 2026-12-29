# Changelog

## 2.1.3

### Fixed
- **Memory grew until Lab Dash was killed** when health checks contacted sites that redirect, such as Gmail. Checks now only read the status, not the page. (#202)
- **A health check turned off in one layout kept running** because of the shortcut's copy in the other. Changing a health check now applies to the desktop and the mobile layout. (#202)

## 2.1.2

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
