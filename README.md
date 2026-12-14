# Report Desk

A local Vue 3 report generator for accomplishment reports, daily stand-ups, and individual performance commitment reviews.

## Run

Use Node.js 20 or newer. Run `npm ci`, then `npm start`. Open <http://127.0.0.1:5173>. Use `npm run dev` to restart the server when server modules change. Set `PORT` to choose a different port.

Open **Data entry** to log dates, projects, modules, and tasks. In **Workspace**, choose a template and select reporting dates. Accomplishment reports include all entries in the inclusive range. IPCR reviews let you select entries from that range. DSM uses the selected meeting date for today's targets and the preceding calendar date for yesterday's work. Enter one task per line for separate bullets. Add optional impediments in Data entry. View stand-up shows blockers from both displayed days. DSM is view-only. For AR, choose **Export AR**, set inclusive work dates, confirm your name and position, and download the Word document. The server fills the supplied form from your entries and sends the file directly. For IPCR, select work entries, choose their categories, and enter a completion status. Each accomplishment uses the recorded Output and entry date. Quantity, Quality, and Timeliness ratings are optional. Export to Excel to fill in commitments and success indicators.

Set your full name, position, and department in **Account**. These values prefill the AR and IPCR employee details and appear on the stand-up and its Discord copy. IPCR uses your department as its division. You can edit the details for an individual export.

## Templates and storage

Edit `public/templates.js` to customize the labels. Each template defines header fields and repeatable row columns. New IPCR reviews use templates/ipcr.xlsx with editable signatories from the template. With a Knowledge-Sharing Session in the review, the weights are Strategic 20%, Core 70%, and Support 10%. Without one, Core receives 90% and Support 10%. The final score appears when each weighted category has rated work. Saved values follow the field and column order, so migrate existing reports before changing a template's structure.

The server binds to loopback. It creates `data/report-desk.xlsx` on first use and opens the same workbook on subsequent starts. The **Users** sheet holds account IDs, usernames, profile details, salts, and scrypt password hashes. The **Entries** sheet stores dated work logs linked to their owners. On first creation, existing account and entry JSON files are imported with their original IDs. The original files are retained. Saved reports are stored under `data/workspaces/<user-id>/reports/`.

Keep the workbook private and close it in Excel before saving changes through the app. To back up or move the app's data, copy the entire `data/` directory while the server is stopped. Set `REPORT_DATA_DIR` to an absolute path to use a different location. Legacy reports at the root of `data/` require an administrator to identify their owner and move them to that user's reports directory.

Sessions use HTTP-only, SameSite=Strict cookies, expire after eight hours, and end on sign-out or server restart. For shared hosting, use an HTTPS reverse proxy and set `NODE_ENV=production` to require secure cookies.

## JSON API

| Method | Path | Result |
| --- | --- | --- |
| POST | /api/register or /api/login | Send username and password to establish a session. Registration accepts optional `fullName`, `position`, and `department`. |
| GET | /api/session | Current user with profile details, or null |
| PUT | /api/account | Save your profile using `fullName`, `position`, and `department`. Empty strings clear fields. |
| POST | /api/logout | Send an empty JSON object to end the session |
| GET | /api/entries or /api/entries/{id} | List or retrieve your work log entries |
| POST | /api/entries | Create an entry with date (YYYY-MM-DD), project, module, and tasks strings, plus optional impediments |
| PUT | /api/entries/{id} | Replace one of your entries |
| GET / PUT | /api/ipcr-settings | Read or save your reusable profile and commitments |
| POST | /api/exports/ipcr | Download the validated period review as an Excel workbook |
| GET | /api/templates | Template IDs, fields, and columns |
| GET | /api/reports | Reports ordered by most recent update |
| GET | /api/reports/{id} | One saved report |
| POST | /api/exports/accomplishment | Download the populated Word form |

Send JSON with `Content-Type: application/json`. The accomplishment export uses your account details by default. You can override `author`, `position`, and `department` for the export.

```json
{
  "from": "2026-12-01",
  "to": "2026-12-02"
}
```

Include the session cookie for template, entry, and report requests. Successful report and entry writes return the record with its ID and update timestamp. Validation errors return HTTP 400 and a JSON `error` message.
