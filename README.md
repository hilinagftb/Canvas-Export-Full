# Canvas Course Exporter (Vercel edition)

A private website that connects to your Canvas, lists every course, and exports
course content, people, grades, discussions and quiz results in bulk.

## How it works

- **Vercel (the server)** handles authentication, Canvas requests and small course imports:
  - checks the passcode
  - keeps your Canvas address and token in an encrypted cookie that page scripts can't read
  - passes Canvas requests from your browser and uploads selected course packages
- **Your browser** does the actual exporting. It queues the courses, waits for Canvas to
  package them, builds the CSV files, and saves everything.
  - **Chrome or Edge:** files are saved straight into a folder you choose, sorted by account hierarchy, term and course.
  - **Other browsers:** course packages download one by one, and people and records come as one .zip.

Keep the tab open while exports run. If the tab is closed or reloaded, your progress is kept in
this browser: reopen the site, reconnect, and click **Resume exports** to continue where you stopped.
Finished exports are not repeated.

**Your Canvas must be reachable from the internet.** Vercel's servers contact Canvas
directly. If your Canvas only works inside your office network or VPN, a Vercel
deployment can't reach it. Use the local version instead.

---

## Deploy to Vercel

### 1. Make a secret key

Run this on your Mac and copy the long string it prints:

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

### 2. Put the code on GitHub

Create a new **private** GitHub repository and upload the contents of this folder:
`api/`, `vercel.json`, `requirements.txt`, `README.md` and `.gitignore`.

### 3. Import it into Vercel

1. Go to vercel.com, click **Add New… → Project**, and import the repository.
2. For **Framework Preset**, choose **Other**. Leave the build settings empty.
3. Open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `SECRET_KEY` | the long string from step 1 |
   | `APP_PASSCODE` | `347890` (or any code you choose) |

4. Click **Deploy**. When it finishes, open the site address Vercel gives you.

### 4. (Recommended) Make the passcode lockout permanent

On Vercel, the app can run on several servers at once. Without shared storage, the
"5 wrong tries" counter is kept on each server separately. For a lockout that holds
everywhere, add a free Redis database:

1. In your Vercel project, go to **Storage** (or **Marketplace**), then **Upstash Redis**, then **Create** and connect it to this project.
2. Vercel adds the connection settings automatically (`KV_REST_API_URL` / `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
3. Redeploy.

Once Redis is connected, the lockout works like this:
- After 5 wrong tries from one address, that address is locked out for 15 minutes.
- After 100 wrong tries per hour across the whole site, every login pauses.

### Deploy from the terminal instead (optional)

```bash
npm install -g vercel
cd canvas-exporter-vercel
vercel                     # first deploy, answer the questions
vercel env add SECRET_KEY  # paste the key, choose Production
vercel env add APP_PASSCODE
vercel --prod
```

---

## Use it

1. Open the site and enter the passcode. Choose **Export courses** or **Import a course**.
2. Enter your Canvas address (like `https://canvas.yourorg.edu`) and an admin access token.
   To make a token: in Canvas, go to **Account → Settings → New access token**.
3. Choose **Where to save**: a folder (Chrome or Edge) or downloads, and a **Folder layout**:
   with accounts and subaccounts, without subaccounts (term / course), or course folders only.
   Full course names are kept; a name is only shortened if it exceeds the 255-byte file name limit.
4. Open **Choose subaccounts** to search or expand the account tree, and check one or more accounts. Their courses,
   including courses in nested subaccounts, are selected automatically. You can
   still clear individual courses in the table. Choose the course state and what
   to export (or a preset), then click **Export N courses**. Changing the account
   selection or course state reloads and reselects the courses. The export summary
   shows the selected items, destination, and an example folder path. The accounts
   available depend on the access token's Canvas permissions.
5. Watch the **Exports** tab for overall progress and a completion summary:
   - Filter by status or type.
   - Click a finished export to see its files, then **Preview** or **Download** them.
   - Use **Download records (.zip)** for all people and records in one file.
   - Use **Download manifest** for a list of every export with its status.
   - Use **Pause** / **Resume** to hold the queue; running exports finish first.
   - Use **Clear history** to forget finished exports so they can be exported again.
6. Courses that are already exported are marked in the table. Use the **Not exported yet**
   filter to find what's left. Press <kbd>/</kbd> to jump to the course search.

**View people** on any course shows everyone enrolled, with search, role filters and a CSV
download. It doesn't need an export.

### Import course content

Connect to the destination Canvas site, choose an account or sub-account and an
existing destination course, then select an `.imscc` file. Choose all content or
select content categories after Canvas reads the package. The destination course
is modified when the import starts; review the course and selections carefully.

This importer accepts packages up to 1 GB. Files larger than 4 MB are sent directly
from the browser to Canvas's file storage; the tab must remain open during the upload.
Canvas permissions, course storage quotas, network settings and upload URL expiry may
impose lower limits. If Canvas does not accept the direct upload, use the destination
course's **Settings → Import Course Content** page. A Canvas course
package restores course content, not users, enrollments, grades or student
submissions. The app does not currently import those records. Selective imports
may not retain linked images or files; review the course and Canvas import issues.

### What you get per course

| Option | Files |
|---|---|
| Course package | `course.imscc`: re-import into any Canvas |
| Course files | `files.zip` |
| Quizzes for other systems | `quizzes_qti.zip` |
| People | `people/people.csv`, `sections.csv`, `groups.csv` |
| Grades and submissions | `grades/gradebook.csv`, `submissions.csv`, `submission_comments.csv`, `assignments.csv` |
| Discussions and announcements | `discussions/discussion_topics.csv`, `discussion_posts.csv`, `discussions_raw.json` |
| Quiz results | `quiz_results/quiz_results.csv` |

Folder exports follow `account / subaccount / term / course / file`, with account
IDs in folder names to distinguish accounts with the same name. Records ZIPs use
the same structure; individual package downloads go to Downloads without folders.
Course folders and downloaded packages use the full course title, with characters
that cannot be used in filenames replaced by underscores. Your operating system
may limit filename lengths. If a package is downloaded directly from Canvas
because its storage does not allow access from this site, Canvas or the browser
chooses its filename; the manifest still contains the full course title.

The **Export all users** button uses the currently selected account or sub-account
and saves `_account_<id>/account_users.csv`. The users returned depend on Canvas
permissions and the account users API.

### Large course packages

Vercel can only pass files up to about 4 MB through itself. For larger packages, the browser:
1. tries to fetch the file straight from your Canvas file storage and stream it to the
   chosen folder without keeping the whole package in memory
2. if that isn't available, asks the browser to download it to **Downloads**. Check
   the browser's download list to confirm it finished; the app cannot verify that download.

If you want large packages saved into your chosen folder too, ask whoever runs your Canvas
file storage (usually an S3 bucket) to allow `GET` requests from your Vercel site address
(a CORS rule).

There is no fixed package-size limit in the export queue, but Canvas, your browser,
filesystem, available disk space, and network can impose limits. Canvas packaging is
checked for up to 24 hours per attempt; retrying checks the existing export again.
Folder names are shortened when needed. If creating the original folder path fails,
the exporter also tries shorter folder names with distinguishing suffixes, keeping the account
hierarchy. The Exports tab and manifest show the actual saved path. The complete path
can still exceed your computer's limit; if saving fails, choose a folder close to the
drive root or use a shorter folder layout. Also check permissions and disk space.
If the Canvas connection expires, the queue pauses. Reconnect and resume the exports;
completed jobs remain in this browser's history.

---

## Run it on your own computer instead

```bash
pip install -r requirements.txt
python3 api/index.py
```

Open http://127.0.0.1:5050. Everything works the same way.

## Security

- The passcode is checked on the server. It isn't stored in the page, and nothing loads before it is entered.
- An unlocked session lasts 8 hours. Use **Lock** (top right) when you're done.
- The Canvas token is encrypted with your `SECRET_KEY` in an HttpOnly, Secure, SameSite=Strict
  cookie. It expires after 8 hours and is never shown to page scripts.
- The server allows Canvas reads, starts course exports, and can import selected course
  content into a destination course you choose. Uploads also contact the file-storage
  service provided by Canvas. Importing can change content in the destination course.
- Use an `https://` Canvas address. The deployed site refuses plain `http://`.
- A 6-digit code is basic protection. Keep the Vercel address private, use the Redis lockout,
  and change `APP_PASSCODE` if it's ever shared. For stronger protection, turn on Vercel's
  own **Deployment Protection** (Password Protection or Vercel Authentication) in the project settings.
- The exported files are student records. Store them on encrypted, access-controlled storage,
  and delete the Canvas token when the project ends.
