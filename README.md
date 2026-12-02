# Team Tracker

Tasks, monthly client documents and AI-prepared financial statements for your team. It runs on GitHub Pages, so it no longer needs Claude.ai.

| Part | What runs it | Cost |
|---|---|---|
| Website | GitHub Pages | Free (public repository) |
| Sign-in, shared data, live updates, who's online | Firebase (Authentication + Cloud Firestore) | Free "Spark" plan is enough for a small team |
| Google Drive and Gmail | Google's own APIs, using each person's own Google account | Free |
| Accounting agents (Claude) | Anthropic API through a small Cloudflare Worker that keeps your API key secret | Worker: free. Claude: pay per use on your Anthropic account |

You'll need about 45–60 minutes the first time. Do the steps in order. Keep a note open, because a few values are copied from one step into the next. Wherever you see one of these placeholders, use your own value:

- `YOUR-GITHUB-USERNAME`: your GitHub username
- `team-tracker`: the repository name (you can choose another)
- `yourcompany.com`: the email domain your team signs in with

Your site address will be **`https://YOUR-GITHUB-USERNAME.github.io/team-tracker/`**. Google and Cloudflare only need the part before the path, **`https://YOUR-GITHUB-USERNAME.github.io`** (no trailing slash). This guide calls that your **site origin**.

---

## What's in this folder

```
index.html          the page
css/style.css       the look
js/app.js           the tracker (tasks, Drive import, email, clients, accounting agents)
js/platform.js      connects the tracker to Firebase, Google Drive, Gmail and the Claude Worker
config.js           your settings (you fill this in; nothing secret goes here)
firestore.rules     who may read and write the shared data
worker/             the Cloudflare Worker that talks to Claude
```

---

## Step 1: Put the files on GitHub

1. Sign in at <https://github.com> (create a free account if you need one).
2. Click **+** (top right) → **New repository**.
   - Repository name: `team-tracker`
   - Visibility: **Public**. GitHub Pages is free for public repositories. Your data does **not** live in the repository. It sits in Firebase behind sign-in, and `config.js` holds no secrets.
   - Click **Create repository**.
3. On the new repository's page, click **uploading an existing file**.
4. Unzip `team-tracker.zip` on your computer. Open the `team-tracker` folder and drag **everything inside it** into the upload area: `index.html`, `config.js`, `firestore.rules`, `README.md`, and the `css`, `js` and `worker` folders.
5. Click **Commit changes**.

> Prefer the command line? From inside the unzipped folder, run:
> ```
> git init && git add . && git commit -m "Team Tracker"
> git branch -M main
> git remote add origin https://github.com/YOUR-GITHUB-USERNAME/team-tracker.git
> git push -u origin main
> ```

## Step 2: Turn on GitHub Pages

1. In the repository, open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**. Set **Branch** to **main** and the folder to **/ (root)**, then click **Save**.
3. Wait about a minute and refresh. GitHub shows **"Your site is live at https://YOUR-GITHUB-USERNAME.github.io/team-tracker/"**.
   If you open the site now, it says *"Setup isn't finished"*. That's expected.

## Step 3: Create the Firebase project (sign-in and shared data)

1. Go to <https://console.firebase.google.com> and sign in with your work Google account.
2. Click **Create a project**. Name it (for example `team-tracker`). You can turn Google Analytics off. Click **Create**.
3. On the project home, click the **Web** icon (`</>`) to add a web app. Give it a nickname, leave **Firebase Hosting** unticked, and click **Register app**.
4. Firebase shows a `firebaseConfig = { ... }` block. Copy these six values into `config.js` under `firebase`: `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.
   Note the **projectId**, because you'll need it again in step 6.
5. In the left menu, open **Build → Authentication → Get started**.
   - **Sign-in method** tab → **Google** → **Enable** → choose a support email → **Save**.
   - **Settings** tab → **Authorized domains** → **Add domain** → `YOUR-GITHUB-USERNAME.github.io` → **Add**.

## Step 4: Create the database and lock it down

1. In the left menu, open **Build → Firestore Database → Create database**.
2. Choose a location close to your team (for India, `asia-south1 (Mumbai)`). Choose **Start in production mode** and click **Create**.
3. Open the **Rules** tab. Replace everything with the contents of `firestore.rules`, after editing two things in it:
   - `yourcompany[.]com` → your domain (keep the `[.]`, for example `plansas[.]co`).
   - `['someone@gmail.com']` → any individual addresses outside your domain who should have access, or `[]` for none.
4. Click **Publish**.
5. In `config.js`, set `allowedDomains` and `allowedEmails` to the same domain and people.

## Step 5: Turn on Google Drive and Gmail access

Firebase created a matching project in Google Cloud. You'll use it here.

1. Go to <https://console.cloud.google.com> and pick your Firebase project in the project picker at the top.
2. **Turn on the two APIs.** Open **APIs & Services → Library**. Search for **Google Drive API** and click **Enable**. Do the same for **Gmail API**.
3. **Set up the consent screen.** Open **Google Auth Platform** (or **APIs & Services → OAuth consent screen**).
   - If you're asked to configure it, enter an app name (Team Tracker) and a support email.
   - **Audience / User type**: choose **Internal** if your company uses Google Workspace. Then only your colleagues can use it, and Google doesn't need to review the app.
     If you sign in with personal Gmail accounts, choose **External**, leave it in **Testing**, and add each person under **Test users** (up to 100).
   - **Data access / Scopes** → **Add or remove scopes** → add these three, then **Update** and **Save**:
     - `.../auth/drive.readonly`: read the bank statements and client folders people can already open
     - `.../auth/drive.file`: save attachments the tracker uploads
     - `.../auth/gmail.send`: send reminders and updates from the person's own Gmail
4. **Allow your website.** Open **APIs & Services → Credentials → OAuth 2.0 Client IDs** and click **Web client (auto created by Google Service)**.
   - Under **Authorized JavaScript origins**, click **Add URI** and enter your **site origin**: `https://YOUR-GITHUB-USERNAME.github.io`.
   - Click **Save**.
   - Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `config.js` → `googleClientId`.

## Step 6: Set up the Claude Worker (for the accounting agents)

**6a. Get an Anthropic API key**

1. Go to <https://console.anthropic.com>, sign in, and add a payment method or credits under **Billing**.
2. Open **API Keys → Create Key** and copy the key. You'll paste it once in 6c and never put it in GitHub.

**6b. Get the Worker tools.** Install **Node.js** (LTS) from <https://nodejs.org>, and create a free account at <https://dash.cloudflare.com/sign-up>.

**6c. Deploy the Worker.** Open a terminal in the `worker` folder of the unzipped files.

1. Open `worker/wrangler.toml` and fill in:
   - `ALLOWED_ORIGINS`: your **site origin**, `https://YOUR-GITHUB-USERNAME.github.io`
   - `FIREBASE_PROJECT_ID`: the projectId from step 3
   - `ALLOWED_EMAIL_DOMAINS` and `ALLOWED_EMAILS`: the same people as in step 4
2. Run these one at a time:
   ```
   npx wrangler login
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler deploy
   ```
   - `wrangler login` opens your browser so you can approve access.
   - `wrangler secret put` asks you to paste the API key.
   - `wrangler deploy` prints the Worker's address, for example `https://team-tracker-claude.yourname.workers.dev`.
3. Open that address in your browser. It should show `{"ok":true,...}`.
4. Put the address into `config.js` → `claudeProxyUrl`.
5. Upload your edited `worker/wrangler.toml` to GitHub too, so it matches what's deployed.

> No terminal? In the Cloudflare dashboard, open **Workers & Pages → Create → Create Worker** and deploy the starter. Click **Edit code**, replace it with the contents of `worker/src/index.js`, and **Deploy**. Then go to **Settings → Variables and Secrets** and add each `[vars]` entry from `wrangler.toml` as text. Add `ANTHROPIC_API_KEY` as a **Secret**.

## Step 7: Publish your settings and try it

1. In GitHub, open `config.js`, click the pencil icon, and paste in your edited file (or upload it again). Click **Commit changes**. Pages republishes within about a minute.
2. Open `https://YOUR-GITHUB-USERNAME.github.io/team-tracker/` and click **Sign in with Google**. Use an allowed account.
3. Click **Connect Google** (top right) and allow Drive and Gmail. You'll do this once per browser session, and again after about an hour. The tracker asks when it needs to.
4. Try each part:
   - Add a task and change its status. Open the site in a second browser window: the change appears there straight away, and you can see each other at the top.
   - **Email update → Send now** sends from your Gmail.
   - **Accounting → Add client**, with a Drive folder link and a due day.
   - **Accounting → Upload** a bank statement → **Prepare financial statements**.

## Step 8: Bring in your team

Send colleagues the site address. Anyone whose email matches your rules can sign in, and their changes appear live for everyone.

To add someone outside your domain, add their address in all four places, then republish:

1. `firestore.rules` (Publish again in the Firebase console)
2. `config.js` → `allowedEmails`
3. The Worker's `ALLOWED_EMAILS` (then run `npx wrangler deploy` again)
4. If your consent screen is External/Testing: **Test users** in Google Cloud

## Changing things later

Edit a file on GitHub (or push from your computer) and Pages republishes automatically. Changes to `worker/` need `npx wrangler deploy` again, and changes to `firestore.rules` need **Publish** in the Firebase console.

---

## How it differs from the Claude version

- **Sign-in:** everyone signs in with Google, and only your domain or listed people get in.
- **Connect Google:** Drive and Gmail access is granted per person, per session, using their own Google account.
- **Sending email:** **Send now** sends directly through Gmail. **Open in Gmail** is still there if you'd rather check the email in Gmail first.
- **Attachments:** files you attach go into a **Team Tracker attachments** folder in your Google Drive and are shared view-only with your company domain.
- **Bank statement PDFs:** these go straight to Claude, which reads scanned statements too. Nothing is copied to Drive.
- **Client folder checks:** the tracker looks at files directly inside each client's Drive folder, not inside subfolders. Ask clients to upload into the main folder, or link the subfolder they use.
- **AI usage:** the accounting agents use your Anthropic API account. A typical month's statement costs a few cents to a few tens of cents, depending on its length.
- **Moving your data:** the data you had in the Claude version (one task, "Project 3") doesn't move automatically. Re-add it.

## Troubleshooting

| What you see | What to check |
|---|---|
| "Setup isn't finished" | `config.js` → `firebase` values are empty or have typos (step 3). |
| Sign-in popup closes with `auth/unauthorized-domain` | Step 3.5: add `YOUR-GITHUB-USERNAME.github.io` to Firebase **Authorized domains**. |
| "The account … doesn't have access" | The email isn't in `allowedDomains`/`allowedEmails` in `config.js`. |
| "Your account doesn't have access to this tracker's data" | `firestore.rules` doesn't include that domain or email, or the rules weren't published (step 4). |
| **Connect Google** shows `redirect_uri_mismatch` or `origin_mismatch` | Step 5.4: the Authorized JavaScript origin must be exactly your site origin, with no path and no trailing slash. |
| Google says "Access blocked: app not verified" | Choose **Internal** (Workspace), or add the person as a **Test user** (External/Testing). |
| Drive or Gmail errors mentioning "API has not been used" | Step 5.2: enable Google Drive API and Gmail API. |
| Accounting agents: "aren't set up" | `config.js` → `claudeProxyUrl` is empty. |
| Accounting agents: "refused the request" | The Worker's `ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID` or allowed emails don't match, or the API key secret isn't set. Run `npx wrangler tail` in `worker/` to see the Worker's log while you retry. |
| Accounting agents: "usage limit" or other Claude errors | Check credits and limits at <https://console.anthropic.com>. |
| Popup blocked | Allow popups for your site, then click the button again. |
