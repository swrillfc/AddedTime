# Added Time Desktop

A private Mac app for a football referee: assignments, match reports, pay, taxes and fitness. Everything is stored on this computer.

## Set up a Mac

1. Xcode Command Line Tools: `xcode-select --install`
2. Rust: https://rustup.rs
3. Node 24.15 or newer (or 22.22.2 or newer on version 22): https://nodejs.org
4. In this folder: `npm install`

## Run and build

| Command | What it does |
|---|---|
| `npm run tauri dev` | Runs the app and reloads as you edit |
| `npm run tauri build -- --bundles app` | Builds the app |
| `npm test` | Tests the interface and the database code |
| `cargo test` (in `src-tauri/`, after one `npm run build`) | Tests the Rust code |

The finished app is `src-tauri/target/release/bundle/macos/Added Time Desktop.app`. Drag it to Applications.

A copy built this way is signed for local use only, not with an Apple developer certificate. It opens normally on the Mac that built it. If you copy it to another Mac, that Mac will ask you to allow it in System Settings, Privacy & Security.

## Releases

A copy downloaded from [Releases](https://github.com/swrillfc/AddedTime/releases) is signed with an Apple Developer ID and updates itself. Move it to Applications before opening it: a Mac does not let an app replace itself in Downloads. When a new version is out, the sidebar says so. Installing it makes a backup first.

A copy you build yourself never updates itself.

### Set up once

In the repository on GitHub, open Settings, Secrets and variables, Actions, and add these repository secrets. Never put them in a file here, in an issue or in a chat.

| Secret | Where it comes from |
|---|---|
| `APPLE_CERTIFICATE` | A Developer ID Application certificate, exported from Keychain Access with its private key as `certificate.p12`, then `base64 -i certificate.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | The password you chose for that export |
| `APPLE_API_ISSUER` | App Store Connect, Users and Access, Integrations: the Issuer ID above the list of team keys |
| `APPLE_API_KEY` | The Key ID of a new team key with Developer access |
| `APPLE_API_KEY_CONTENT` | The text inside that key's `.p8` file. It can be downloaded only once |
| `TAURI_SIGNING_PRIVATE_KEY` | `npx tauri signer generate -w ~/.tauri/added-time.key`, then the text inside `~/.tauri/added-time.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password you chose for that key. It cannot be empty |
| `UPDATE_PUBLIC_KEY` | The text inside `~/.tauri/added-time.key.pub` |

Keep `added-time.key` and its password somewhere safe as well. Without them, no copy already installed can be updated, and the next version has to be downloaded by hand.

### Make a release

1. Raise `version` in `src-tauri/Cargo.toml`, run `cargo check` in `src-tauri/`, and write what is new in `release-notes.md`. Commit and push.
2. Tag it with the same version: `git tag desktop-v0.2.0 && git push origin desktop-v0.2.0`
3. GitHub tests, builds, signs and notarises it, and makes a draft release. Download the `.dmg` from the draft and try it.
4. Publish the draft. Installed copies see it within a day. Do not mark it as a pre-release: the app does not look at those.

## Your data

`~/Library/Application Support/com.addedtimewatchworks.desktop/addedtime.db`

Everything the app knows is in that folder. Do not put the folder itself in iCloud Drive or Google Drive: syncing a database while it is open can damage it. Use backups instead.

## Match reports

1. Enter your name in Settings, Your Details. Give each league its "Send reports to" address in Settings, Leagues.
2. Log the match, then its cards and goals under Events.
3. Under Report, add comments and fix anything listed as missing. Mark final makes version 1.0.
4. Email report opens a draft in your mail app with the PDF attached. You check it and send it.

Change something afterwards and the report shows what is different. Issue corrected version makes 1.1, asks for a reason, and can print the changes in the PDF. Every version stays in the changelog.

A league with its own questions gets a template in Settings, Report Templates.

## Registrations

Add each association you register with, when it expires, and the leagues you need it for. Courses, background checks and fitness tests go under Requirements, and one can count towards several associations.

- The dashboard lists what expires within 60 days, or can be renewed already. Reminders appear in the app only.
- A scheduled match warns you when something its league needs will have expired by then. You can still save it.
- **Renew** fills in the next dates for you to check, and keeps the old period as history.

The app does not know any association's own deadlines: it works from the dates you enter.

Edit a registration or requirement to attach its certificate. **Record fee** turns a registration's fee into an expense.

## Finances

1. Add what each league pays under Finances, Pay rates. Give each venue its round trip in miles under Settings, Venues, or let the app look it up (below).
2. After your matches, Fees lists those without a fee and Drives those without a drive. Each has one button to add them all. Two matches at one venue on one day are one drive.
3. When a deposit arrives, tick the fees it covers and mark them paid. Income counts in the year it was paid.
4. Add expenses, then edit one to attach its receipt. Receipts are copied into the app's folder and are part of every backup.
5. Taxes shows profit by Schedule C line and what to set aside for each payment period. **Save for a spreadsheet** writes every row behind it to a CSV file.

### Look up distances

Optional, and free. Sign up at https://account.heigit.org, copy your key, and paste it with your home address under Settings, Home & Distances. A venue with a location then has a **Look up distance** button. The key stays in the Mac's Keychain, so a new Mac needs it again.

© openrouteservice by HeiGIT | Data from OpenStreetMap

### Taxes

The estimate is for planning, not tax advice. Each year needs a few things from you:

- The new IRS mileage rate, under Drives, once it is announced. Until then the last rate is used and the app says so. A change in the middle of a year is a second rate with its own start date.
- The Social Security wage base, under Taxes, Change. 2026 and 2027 are filled in.
- An answer from a tax preparer on whether your drives count. The IRS treats many drives between home and work as commuting. Deduct drives, under Taxes, leaves them out of the estimate and keeps the log.

## Insights

Calculated on this Mac from the matches you worked, and narrowed by the same filters as the dashboard.

- **What stands out** lists differences between your leagues, age groups, roles, venues and so on. Each needs at least 10 matches on both sides, and has to be too large to be down to chance.
- **Compare your matches** shows the averages for any of those groups.
- **Teams you will see again** covers your next five matches.

You can also ask a question in plain words, such as "How many cautions for dissent last year?". Apple's on-device model turns the question into search settings and the app does the counting, so the numbers never come from the model. The line under each answer says what was counted. This needs an Apple silicon Mac with macOS 26 or later and Apple Intelligence. Nothing leaves your Mac.

## Watch files

Under Integrations / Import, choose FIT, GPX or TCX files, or a ZIP with them inside. The app proposes the match each recording ran through, from the kickoff time and the length of the halves, and you can change that before or after importing. One recording can cover several matches.

- FIT is the best choice when there is one: it holds everything the watch measured. On the Garmin Connect website, Export Original gives a ZIP with the FIT file inside, and it can be chosen as it is.
- **Everything on Strava at once:** on the Strava website, under Settings, My Account, request a download of your account, and choose the ZIP that Strava emails you. Only recordings made during a match are offered, so add your matches first. The app does not connect to Strava itself, because Strava's rules for apps do not allow keeping recordings or analysing them.
- A recording that is already there is left out, also when it comes in another format.
- The original file is kept in the data folder and in your backups, so it can be read again later.
- The Apple Watch does not save files itself, so it needs an app that exports workouts.

## Heatmaps and movement

A match with a recording has a **Movement** tab: distance, top speed, sprints, heart rate, time at each speed, charts minute by minute, and a heatmap of where you were. **Pitch Analytics & Heatmaps** adds the matches up, and follows the same filters as the dashboard.

- **Halves:** the app works them out from how you moved. Check the four times and save them.
- **Corners of a field:** a heatmap needs the four corners of the pitch, once for each field. The dashboard lists fields of coming and recorded matches that do not have them. Drag the corners on a satellite picture, over the line of where you went, or paste them from Apple Maps.
- **Satellite pictures** come from Mapbox with your own token (Settings, Maps). It is kept in the Keychain. Mapbox gets the location of the field while that page is open, and no picture is saved.
- For assistant referees, the season heatmap turns every match so that your touchline is at the bottom.
- Speeds: jogging from 4.5 mph, running from 8 mph, sprinting from 12 mph. A sprint lasts at least two seconds.

## Appearance

Under Settings, Appearance: Dark (to begin with), Light, or Auto, which follows the Mac.

## Weather

A match shows its forecast from 15 days before kickoff. Afterwards, the app looks up what the weather was and saves it with the match. **Fill in weather and temperature** copies it into the match, and so into the report: nothing is filled in without you. It is an estimate for the area, not a reading at the field.

This needs a kickoff time and a venue with a location. Under Settings, Venues, use **Find from address** (US street addresses), or **Look up in Apple Maps** for a park, then paste the place's link or coordinates.

To do this the app sends [Open-Meteo](https://open-meteo.com/) the match date and the venue's position, rounded to about half a mile, and sends the US Census Bureau an address when you ask it to find one. No teams, names or results are sent. Open-Meteo is free for non-commercial use and its data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Backups

Settings, Backup & Import. Choose one or more places:

| Place | Folder |
|---|---|
| This Mac | `Documents/Added Time Backups` |
| iCloud Drive | `Added Time Backups` in iCloud Drive |
| Google Drive | `Added Time Backups` in My Drive (needs Google Drive for desktop) |
| Another folder | `Added Time Backups` in the folder you choose, such as a USB drive |

The app backs up at the first open of each day and soon after changes, and when you quit if something is not backed up yet. It keeps the newest 30 automatic files in each place, and never deletes the ones you make with Back up now.

A password is optional. A forgotten one cannot be recovered.

### Move to a new Mac

1. On the old Mac, choose Back up now.
2. On the new Mac, install the app and open it.
3. Settings, Backup & Import, Import a backup, and pick the newest file.
4. Turn on the backup places and set the password again. Those settings belong to each Mac.

If the database will not open, the error screen offers the same import.

### Undo an import

Undo import steps back one import at a time, to the data you started with. The app also makes an ordinary backup before each import and undo, and keeps what was replaced for at least 30 days in `before-restore` in the data folder.

### Open a backup without the app

A backup is an ordinary zip file with the database and one CSV per table:

    unzip "Added Time 2026-12-27 auto.atbackup" -d backup

With a password, decrypt it first with [age](https://age-encryption.org):

    age --decrypt -o backup.zip "Added Time 2026-12-27 auto.atbackup"
    unzip backup.zip -d backup

## For developers

- Reads go through `useDb().select`. Every write goes through `useDb().batch`, which keeps all of its statements or none.
- Never edit a migration that has shipped. Add the next numbered file in `src-tauri/migrations/` and list it in `src-tauri/src/db.rs`, then raise `SCHEMA_VERSION` in `src/db/types.ts`.
- Never `DROP` or rebuild a table in a migration. Migrations run in a transaction with foreign keys on, so dropping a parent table silently deletes its children (dropping `matches` would delete every card and goal). Adding tables, columns and indexes is safe. If a rebuild is ever unavoidable, run it before the SQL plugin loads, with foreign keys off, and test that no child rows are lost.
- Write in British English, in the app, the reports and the docs, and call the game football. Names from CSS, libraries and the first migration keep their spelling.
