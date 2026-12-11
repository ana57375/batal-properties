# Batal Properties

A simple, private app to record the rent your tenants pay each month and share it between your family.

- Data is stored only on your iPhone. No server, account, iCloud, analytics or tracking.
- Works offline once installed.
- Starts empty. There are no sample properties or payments.

Live app: https://ana57375.github.io/batal-properties/

---

## Using the app

### Each month

1. Open the **Month** tab. Use the arrows, or tap the month name, to choose a month (for example November 2026).
2. Tap a tenant who paid. The rent is already filled in.
   - Change the amount if they paid less or more.
   - Set the date they paid. The month you are viewing is the rent month, so rent for November paid on 2 December still counts in November.
3. The total collected and each family member's share update straight away.

### Shared expenses and extra income

Under the tenants, tap **Add expense** or **Add extra income**, then enter the amount and a short description. Tap one later to change or remove it.

Each month is worked out in this order:

1. Total rent received + extra income − shared expenses = **net distributable income**.
2. Each family member's share is their part of the net amount, to the piaster.
3. Each person's added or deducted amounts are then applied to give their final amount.

Shared expenses are kept separate from amounts deducted from one person.

### Adjusting a family member's amount

Tap a family member, then **Deduct amount** or **Add amount**, and enter the amount. A note is optional.

- To move money from one person to another, deduct it from one and add it to the other.
- If the deducted and added amounts don't balance, the month shows a short note with the difference.
- Tap the bin icon to remove an amount.

### Sharing on WhatsApp

Tap **Share on WhatsApp** at the bottom of the month. You see the image first. Then choose WhatsApp and your family group.

The image shows the month, the tenants who paid and how much, the total collected, and each family member's amount. If someone's amount was adjusted, a small line shows their share and the change.

When the month has extra income or shared expenses, the image also shows the total rent received, each extra income and expense, and the net distributable income. Months without them look exactly as before.

### Properties

In the **Properties** tab you can add, edit and stop tracking properties.

- Each property has a name, an optional tenant name, a rent amount, how often rent is paid (every month, every 3 months, every 6 months or once a year), and the first rent month.
- If the rent changes, edit the amount and choose the month the new rent starts. Earlier months keep the old rent.
- **Stop tracking** hides a property from new months and keeps its past payments. **Delete** removes it and its payments.

#### Contract details

Open a property and tap **Contract details**: contract start and end dates, the yearly rent increase (a percentage or a fixed amount) and the next increase date. The section stays folded until you open it.

- 30 days before a rent increase or the end of a contract, a reminder appears at the top of the current month and a dot appears on the Properties tab.
- Tap an increase reminder to see the suggested new rent. Change it if needed, choose the month it starts, and tap **Confirm new rent**. Earlier months keep their rent. The next increase moves on by one year. **Keep the current rent this year** just moves the reminder to next year.
- The app can't send notifications while it is closed. **Add reminders to Calendar** saves a calendar file for the property with alerts 30 and 7 days before. Open it to add the reminders to the iPhone Calendar.

### Calculator

The **Calculator** tab splits any amount by your family's names and parts. Enter an amount to see each share. **Share** sends the result as text, and **Reset** clears it. Nothing typed here is saved, and it never changes your rent records.

### Family and shares

Rent is shared by parts. The default is 2 : 2 : 1 : 1 (you, your brother and your two sisters). You can change names and parts in **Settings → Family**.

This default follows the rule that a son receives twice a daughter's share, which applies when the children are the only heirs to the remainder of an estate. A surviving spouse or parent, other heirs, a will or another agreement can change the shares.

Shares are calculated on the rent collected for the month, to the piaster, so they always add up exactly to the total.

---

## Backups (Files app, no iCloud)

1. Go to **Settings → Save backup to Files**.
2. Choose **No password** or **With password**, then **Create backup**.
3. Tap **Save to Files** and choose **On My iPhone**. You can make a folder called "Batal Properties" the first time.

- Backups include all properties and contract details, payments, family details, shared expenses, extra income and adjusted amounts.
- File names include the date and time, for example `Batal-Properties-Backup_2026-12-11_10-30-00.json`.
- Every backup has a checksum. A backup that has been changed or damaged is not restored.
- A forgotten backup password cannot be recovered.
- To restore, use **Settings → Restore from a backup**. Backups made by the earlier version of the app can also be restored.
- When you have changes that are not in a backup, a small dot appears on the Settings tab.

---

## Passcode

**Settings → Passcode** turns on a 6-digit passcode. Only a salted hash of it is stored on the device. The app locks when it opens and after a minute in the background.

If you forget the passcode, the only option is to erase the data and restore from a backup.

---

## Installing and updating

1. Open the app's address in **Safari** on your iPhone.
2. Tap **Share → Add to Home Screen → Add**.
3. Always open it from the Home Screen icon. The installed app keeps its own data, separate from Safari.

When a new version is published, the app shows **A new version is ready**. Tap **Update**.

### Upgrading from the earlier, more detailed version

The first time the new version opens, it carries over your family members, properties with their contract details, payments and adjusted amounts. Records of money already sent to family members are not used in this version. The earlier data is left untouched on the device.

### Hosting

The app is plain HTML, CSS and JavaScript, so any static HTTPS host works. On GitHub Pages: **Settings → Pages → Deploy from a branch → main / (root)**.

Keep the same web address. Data is tied to the address, so if you move, install from the new address and restore a backup.

---

## iPhone limits

- **No notifications.** A web app that stores data only on the device cannot notify you while it is closed. Reminders appear inside the app, and you can add them to the iPhone Calendar.
- **Storage.** iOS keeps the data of Home Screen apps, but deleting the app from the Home Screen deletes its data. Keep backups in Files.
- **Face ID** is not available to web apps in a reliable, secure way, so the app uses a passcode instead.

---

## For developers

- `js/core/calc.js`: month calculations (statuses, totals, net distributable income, shares, adjustments) and contract reminders.
- `js/core/ics.js`: calendar file with contract and increase reminders.
- `js/core/legacy.js`: converts data from the earlier version.
- `js/core/backup.js`: backup files, checksums and validation.
- `js/data/store.js`: storage in IndexedDB.
- `js/views/`: the Month, Properties, Calculator and Settings screens.
- `js/ui/image.js`: the WhatsApp image.
- `npm test` runs the unit tests. `tests/e2e.mjs` runs a full browser test with Playwright.
- After changing files, run `node tools/build-sw.mjs` so installed apps receive the update.
