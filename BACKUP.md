# Backing up to DigitalOcean Spaces

The app can copy its workouts and settings to a private Space. It uploads straight from the browser; there is no server.

## Setting up

1. **Create a Space** in DigitalOcean (Spaces Object Storage), with file listing restricted and the CDN off. Any region will do.
2. **Allow the app to reach it:** open the Space → **Settings** → **CORS Configurations** → **Add**:
   - Origin: `https://serotonin.ai`
   - Allowed Methods: GET and PUT
   - Allowed Headers: `*`
   - Access Control Max Age: `5`
3. **Create a key for just this Space:** **Access Keys** → **Create Access Key** → **Limited access**, tick the Space and pick **Read/Write/Delete**. The secret is shown only once.
4. **In the app:** Settings → **Backup**. Enter the Space's address (e.g. `my-space.nyc3.digitaloceanspaces.com`), the access key and the secret key, then **Connect**. That checks the details and makes the first backup.

## What it does

- Backs up when a workout ends, on leaving it, and on opening the app, if anything has changed and the device is online. A failure shows in Settings, and as a message after three days without a backup.
- Keeps one file per device per day: `weights/2026-12-24-1a2b3c4d.json`. The app never deletes backups.
- **Restore…** adds workouts that are missing and updates ones that are newer in the backup. It removes nothing, but brings back workouts deleted since that backup. Settings are restored only if none have been changed on the device.

## Security

The key is stored in this browser's `localStorage`, so anything else served from serotonin.ai could read it on this device. Someone who has it could read, change or delete everything in the Space. Use a Space only for this, and a key limited to it. If it may have leaked, delete the key in DigitalOcean.
