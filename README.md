# Batal Properties

Batal Properties is a private app for managing your rental properties, the rent you collect, and how that rent is split among your family. It is a Progressive Web App (PWA) built with plain HTML, CSS and JavaScript.

- Your data is stored only on your iPhone, in IndexedDB.
- It works offline.
- There is no server, account, subscription, analytics or tracking.
- It starts empty. There are no sample properties or payments.

---

## 1. Put it online (free HTTPS hosting)

iPhone only installs a web app that comes from an `https://` address. You can host it with any of the free options below. Upload **the contents of this folder**: `index.html` has to be at the top level of the site.

> **Keep the same address forever.** Your data is tied to the exact web address. If you move to a new address later, install the app from the new address and restore your latest backup.

### Option A: GitHub Pages (recommended)

This option is free and stays up permanently.

1. Create a free account at github.com.
2. Create a new repository, for example `batal-properties`, and make it **Public**.
   - Free GitHub Pages needs a public repository.
   - Only the app's code becomes public. Your financial data never leaves your phone.
3. On a computer, open the repository and choose **Add file → Upload files**. Drag in everything inside this folder, including the `css`, `js`, `icons` and `splash` folders. Then choose **Commit changes**.
4. Go to **Settings → Pages**.
   - Under "Build and deployment", choose **Deploy from a branch**.
   - Set the branch to `main` and the folder to `/ (root)`.
   - Choose **Save**.
5. After about a minute, your app is live at `https://<your-username>.github.io/batal-properties/`.

### Option B: Netlify

1. Create a free account at netlify.com and **stay signed in**. Sites dropped while signed out are deleted after about an hour unless you claim them.
2. Open app.netlify.com/drop and drag this folder onto the page.
3. You get an address like `https://<name>.netlify.app`.
4. To update the app later, drag the new folder onto the site's **Deploys** page.

### Option C: Cloudflare Pages

1. Sign in to dash.cloudflare.com.
2. Go to **Workers & Pages → Create → Pages → Upload assets**.
3. Upload this folder.

---

## 2. Install it on your iPhone

1. Open your app's address in **Safari**.
2. Tap **Share → Add to Home Screen**. If you see **Open as Web App**, make sure it is turned on. Then tap **Add**.
3. From now on, open **Batal Properties from the Home Screen icon**.
   - The Home Screen app keeps its own storage, separate from Safari.
   - Do the setup and enter your data in the installed app, not in a Safari tab.
4. The first time you launch it, setup walks you through three steps:
   - Your family's real names.
   - Confirming the distribution shares.
   - An optional 6-digit PIN.
   - You can also restore from a backup at this step instead.

**Offline:** after the first launch, the app works without internet.

**Updates:** when you upload a new version, the app shows "A new version is ready". Tap **Update**.

---

## 3. Everyday use

- **Receive rent**
  1. Tap **Home → Receive Rent**.
  2. Pick the property. The expected amount and the oldest unpaid month are already filled in.
  3. Tap **Confirm**.
  - You can select several months at once.
  - You can change the amount. A smaller amount is recorded as a partial payment. A larger amount automatically pays the following months in advance.
  - Typing an amount pays off the oldest selected month first.
  - The app warns you about possible duplicate payments: the same reference, or the same amount within 3 days.
- **Quarterly or other payment schedules**
  - When adding or editing a property, choose how often rent is paid: **Monthly**, **Quarterly**, **6 months** or **Yearly**.
  - Enter the rent **per payment** (for example the quarterly amount). Set the first payment month and whether rent is paid in advance or at the end of each period.
  - The whole period is due on one date. Receive Rent pre-fills the full amount and selects all its months.
  - Reminders, the dashboard and reports count each payment in the month it is due.
  - The frequency can be changed until the first payment is recorded.
- **Share on WhatsApp**
  - The **Share on WhatsApp** button appears right after you record a payment. It is also on each payment's details screen, and under Shares → Share.
  - You see a preview first. **Image** is the default. **PDF** and **Text** are also available.
  - Tap **Share on WhatsApp**, choose WhatsApp in the iOS share sheet, pick your family group, and send.
  - Statements can cover one payment, a month, a year or a custom date range, for all properties or only the ones you choose.
  - Statements never include tenant details, phone numbers, notes or bank references.
- **Shares tab**
  - Shows what each family member is entitled to, what you have transferred to them, and their outstanding balance.
  - Use **Record Transfer** to log a transfer. Transfers are kept separate from rent, so nothing is counted twice.
  - Each family member has a profile page with a statement you can share as a PDF.
- **Rent increases**
  - The app reminds you 30 days and 7 days before an increase, and on the day.
  - Each property is set to either "Confirm manually" or "Apply automatically". Choose automatic only for increases explicitly agreed in the contract.
  - Payments from earlier months never change.
- **Reports** (More → Reports)
  - Eight reports: monthly collection, annual income, property statement, outstanding rent (with ageing), family distribution, increase history, expected vs actual, and year-over-year growth.
  - You can filter them and export them to PDF or to an Excel-compatible CSV file.

### About the 2 : 2 : 1 : 1 distribution

The default shares follow the rule that a son receives twice a daughter's share, which applies when the children are the only heirs to the remainder of an estate.

- These shares do **not** apply automatically. For example, a surviving spouse or parent, other heirs, a will, or a different ownership arrangement all change the shares.
- Setup will not continue until you confirm the shares.
- You can change names and shares in **More → Family & shares**.
- Individual properties can have their own ownership percentage, for example 50% owned with someone outside the family, or their own custom shares.
- Every payment is split to the piaster using the largest-remainder method, so the shares always add up exactly to the amount received.

---

## 4. Backups (to the Files app, without iCloud)

1. Open **More → Backup → Save Backup to Files**.
2. In the share sheet, choose **Save to Files → On My iPhone → Batal Properties → Save**. The first time, tap the folder icon with a + to create the "Batal Properties" folder.

What the backups include:

- **Everything:** properties, tenants, payments, rent history, family members, transfers, settings and the activity log.
- **Timestamped file names**, for example `Batal-Properties-Backup_2026-12-11_09-30-00.json`.
- **Optional password protection** with AES-256 encryption. There is no way to recover a forgotten backup password.
- **A SHA-256 checksum.** A restore checks it, along with every record, before it replaces anything.

To restore, go to **More → Backup → Restore from Backup File** and pick the file from the Files app. Before a restore, the app saves a snapshot of your current data, so you can undo the restore.

The app shows the date of your last backup. It reminds you to back up after you record payments, and when your chosen backup interval has passed.

---

## 5. iPhone limitations

- **Notifications:** a web app that stores data only on the device cannot wake itself up to send notifications. So:
  - Reminders appear inside the app and as a count on the app icon. The count updates each time you open the app.
  - For alerts that arrive while the app is closed, go to **More → Reminders → Add to Apple Calendar**. This creates calendar events with alerts.
  - If Calendar does not open from the Home Screen app, send the file to yourself by Mail and tap the attachment, or use Safari.
- **Storage:**
  - Deleting the app's Home Screen icon deletes its data.
  - iOS may clear website data when the phone is critically low on space.
  - Clearing website data in Safari's settings can also affect the app.
  - The app asks iOS for persistent storage, but iOS decides whether to grant it.
  - **Regular backups to Files are your safety net.**
- **Files:** a web app cannot save files into a folder by itself. Every backup goes through the iOS share sheet, where you pick the folder.
- **Face ID:** turn it on in More → Security after you set a PIN. It unlocks the app quickly, but the data is not encrypted with Face ID.
  - The PIN and Face ID keep the app's screens private.
  - Your data at rest is protected by iOS device encryption.
  - If you forget your PIN, delete the app and restore your latest backup.

---

## 6. For developers

```
index.html            App shell, iOS meta tags, launch images
manifest.json         PWA manifest
sw.js                 Service worker (generated by tools/build-sw.mjs)
css/app.css           Design system (light/dark)
js/core/              Pure financial logic (money, dates, rent, ledger, shares, reports, backup, ICS, CSV, distribution)
js/data/              IndexedDB wrapper and app state
js/ui/                DOM helpers, sheets, charts, PDF and statement-image renderers, sharing
js/views/             Screens and sheets
icons/, splash/       App icons and iOS launch images
tests/                Unit tests (node --test) and the browser end-to-end script
```

- Money is stored as whole piasters, so no floating-point rounding can creep into calculations.
- After you change any file, run `node tools/build-sw.mjs` before uploading. It refreshes the offline cache version, so installed copies update.
- `npm test` runs 30 unit tests of the financial core.
- `tests/e2e.mjs` runs a full browser walkthrough using Playwright.
