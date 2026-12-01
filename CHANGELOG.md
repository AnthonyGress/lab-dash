# Changelog

## 2.1.0

### Added
- **AMD GPU in System Monitor**: new *GPU Usage* and *GPU Temperature* gauges, and GPU usage, temperature, VRAM temperature, VRAM usage and fan speed in the System Information dialog. Read from the `amdgpu` driver through the `/sys` mount, with nothing else to set up.
- **Disable the health check of a shortcut**: set *Health Check Type* to *Disabled* to hide the status dot. Lab Dash then no longer contacts the service.
- A Discord server for the community: https://discord.zen-labs.org

### Changed
- **Skeletons instead of loading spinners**: while a widget waits for its first data it shows placeholders in the shape and size of its content, so the dashboard no longer jumps when the data arrives.

### Fixed
- System Information showed the OS of the container (Debian) instead of the OS of the host. To get the host's, add `- /etc/os-release:/host/etc/os-release:ro` to the volumes in your compose file. Installs that mount the Docker socket show it without that change. The Helm chart mounts the file for you. 
> **NOTE** this requires an update to the compose file
