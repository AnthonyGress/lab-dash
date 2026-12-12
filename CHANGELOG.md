# Changelog

## 2.1.2

### Changed
- **Uptime widget follows the dashboard**: services are listed in the order their shortcuts appear, home first and then each page, top to bottom and left to right. Only services on the layout in view are listed: the desktop layout on a computer, the mobile layout on a phone. To order them another way, edit the widget and pick *Sort By*: *Name*, *Status (down first)* (the order until now) or *Uptime (lowest first)*.

### Fixed
- **Shortcuts inside a group could not be edited**: in *Edit App Shortcut*, typing had no effect, dropdown options could not be picked and checkboxes did not change, because every click in the dialog was also taken as the start of dragging the group. On a slow connection, what had been typed could also disappear a few seconds later. Clicks in the dialog now only edit the shortcut.
- **Changes typed in *Edit Page* or a grouped shortcut's dialog were lost** when the dashboard updated in the background, for example when the internet status changed or a phone was turned to the other orientation. They are now kept until you save or close the dialog.

## 2.1.1

### Added
- **Log file that survives restarts**: everything Lab Dash logs is now also written, with the time and level, to `logs/lab-dash.log` in the config folder, so the reason for a failed start or a crash is still there after the container restarts or is recreated. At 5 MB the log is renamed to `lab-dash.log.1`, replacing the one before, and a new one is started, so logs never take more than about 10 MB. Set `LOG_MAX_SIZE_MB` to change the limit, or to `0` to turn the file off. Nothing has to be changed in the compose file. See [Logs](README.md#logs).

### Fixed
- **"Too many requests" errors that locked you out of the dashboard**: when the icon of a Sonarr, Radarr, Overseerr or Jellyseerr widget failed to load, the widget requested a missing fallback icon hundreds of times a second until the server's rate limit blocked every page and API call. A broken icon is now hidden instead, icons and the page itself no longer count toward the rate limit, and rate limit messages in the log now name the client's IP.

## 2.1.0

### Added
- **AMD GPU in System Monitor**: new *GPU Usage* and *GPU Temperature* gauges, and GPU usage, temperature, VRAM temperature, VRAM usage and fan speed in the System Information dialog. Read from the `amdgpu` driver through the `/sys` mount, with nothing else to set up.
- **Disable the health check of a shortcut**: set *Health Check Type* to *Disabled* to hide the status dot. Lab Dash then no longer contacts the service.
- **Uptime monitoring**: services with a health check are now checked around the clock, every 30 seconds by default, whether or not the dashboard is open. A status dot changes the moment its service does, turns amber while a service that stopped answering is checked again, and opens the service's recent checks, 24 hour and 30 day uptime and response time when clicked.
- **Uptime widget**: lists every monitored service with its state, recent checks, uptime and response time, whatever is down first.
- **Notifications when a service goes down or comes back**: tick *Notify on Status Change* on a shortcut, then turn notifications on for a device under *Settings > Notifications*. They arrive as push notifications in the browser or the installed app, also while Lab Dash is closed, and as a message in the dashboard while it is open.
  - **Push notifications need HTTPS.** Browsers do not allow them on pages opened over plain `http://`, such as `http://192.168.x.x:2022`, on any device. The only exception is `http://localhost` on the machine running Lab Dash. A reverse proxy with a certificate, Tailscale or a Cloudflare Tunnel all work; a self-signed certificate only on devices that trust it.
  - The server and the device both need internet access: notifications travel, encrypted, through the push service of the browser's vendor.
  - On iPhone and iPad they need iOS/iPadOS 16.4 or later and Lab Dash installed to the Home Screen.
  - They are turned on in Settings, so for now only admin accounts can subscribe a device.
  - Without HTTPS nothing else is affected: status dots, uptime history, the Uptime widget and the messages inside an open dashboard work as before.
  - Full list and ways to get HTTPS: [Push notifications](README.md#push-notifications).
- *Settings > Notifications* also sets how often services are checked and how many more failed checks it takes before one counts as down.
- A Discord server for the community: https://discord.zen-labs.org

### Changed
- Health checks no longer run only while a dashboard is open, and no longer every 2 minutes: see *Uptime monitoring* above. Set *Health Check Type* to *Disabled* on a shortcut that should not be contacted.
- Two new files are kept next to `config.json`: `monitor-state.json` (uptime history) and `push.json` (the devices subscribed to notifications). Nothing has to be changed in the compose file; include them when you back up or move the config folder.
- **Skeletons instead of loading spinners**: while a widget waits for its first data it shows placeholders in the shape and size of its content, so the dashboard no longer jumps when the data arrives.

### Fixed
- System Information showed the OS of the container (Debian) instead of the OS of the host. To get the host's, add `- /etc/os-release:/host/etc/os-release:ro` to the volumes in your compose file. Installs that mount the Docker socket show it without that change. The Helm chart mounts the file for you. 
> **NOTE** this requires an update to the compose file
