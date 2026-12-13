# Lead Capture Setup (Cloudflare Pages Functions -> Google Apps Script -> Google Sheet)

## Brevo newsletter integration

The newsletter form requires a Cloudflare Turnstile check before the Pages
Function requests a Brevo double opt-in email. Brevo adds the contact to the
newsletter list after the recipient clicks the confirmation link.

Configure these values in Cloudflare Pages before deploying:

- `PUBLIC_TURNSTILE_SITE_KEY`: build variable for a Managed Turnstile widget.
  Authorize each hostname serving the form, including any preview used for testing.
- `TURNSTILE_SECRET_KEY`: encrypted runtime secret for the same widget.
- `BREVO_API_KEY`: encrypted runtime secret with Contacts access.
- `BREVO_LIST_ID`: runtime variable, `3` for ERP Search Newsletter.
- `BREVO_DOI_TEMPLATE_ID`: runtime variable for the active Brevo confirmation
  template. Include the confirmation link using `{{ params.DOIurl }}`.

Verify in a configured preview with an address you control. Confirm that the
email arrives, that the address is absent from the newsletter list before
clicking, and that the click adds it to the list and returns to the website.
Also verify that the form rejects missing or expired Turnstile verification.

Brevo is the subscription record. Website signup requests no longer write to
the backup newsletter sheet or send its admin notification because those
actions previously ran before email ownership was verified. Existing sheet
records remain available. The Apps Script below supports assessment intake
and includes the legacy newsletter branch for reference.

## 1) Create the Google Sheet

Create one spreadsheet with two tabs:

- `AssessmentLeads`
- `NewsletterLeads`

Headers:

`AssessmentLeads`:

`submittedAt | email | phoneCountryCode | phoneNumber | companySize | projectType | priorities | page | relayAt | relayPath`

`NewsletterLeads`:

`submittedAt | email | page | relayAt | relayPath`

## 2) Create Apps Script Webhook

In the spreadsheet: `Extensions` -> `Apps Script`

Use this script:

```javascript
const ASSESSMENT_TAB = 'AssessmentLeads';
const NEWSLETTER_TAB = 'NewsletterLeads';
const SHARED_SECRET = ''; // optional: set same value as LEAD_WEBHOOK_SHARED_SECRET in Cloudflare
const NOTIFY_EMAIL = 'rahul@leadscaler.co';

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');
    if (SHARED_SECRET && payload.relaySecret !== SHARED_SECRET) {
      return output({ok: false, error: 'Invalid relay secret'});
    }

    const sheet = SpreadsheetApp.getActiveSpreadsheet();
    if (payload.type === 'assessment') {
      const tab = sheet.getSheetByName(ASSESSMENT_TAB);
      if (!tab) throw new Error('Missing AssessmentLeads tab');
      tab.appendRow([
        payload.submittedAt || new Date().toISOString(),
        payload.email || '',
        payload.phoneCountryCode || '',
        payload.phoneNumber || '',
        payload.companySize || '',
        payload.projectType || '',
        payload.priorities || '',
        payload.page || '',
        payload.relayAt || '',
        payload.relayPath || '',
      ]);
      sendAssessmentEmail(payload);
      return output({ok: true});
    }

    if (payload.type === 'newsletter') {
      const tab = sheet.getSheetByName(NEWSLETTER_TAB);
      if (!tab) throw new Error('Missing NewsletterLeads tab');
      tab.appendRow([
        payload.submittedAt || new Date().toISOString(),
        payload.email || '',
        payload.page || '',
        payload.relayAt || '',
        payload.relayPath || '',
      ]);
      sendNewsletterEmail(payload);
      return output({ok: true});
    }

    return output({ok: false, error: 'Invalid type'});
  } catch (error) {
    return output({ok: false, error: String(error)});
  }
}

function doGet() {
  return output({ok: true, service: 'lead-capture'});
}

function sendAssessmentEmail(payload) {
  const subject = 'New ERP assessment lead';
  const body = [
    'A new assessment lead has been submitted.',
    '',
    'Email: ' + (payload.email || ''),
    'Phone: ' + [payload.phoneCountryCode || '', payload.phoneNumber || ''].join(' ').trim(),
    'Company size: ' + (payload.companySize || ''),
    'Project type: ' + (payload.projectType || ''),
    'Priorities: ' + (payload.priorities || ''),
    'Page: ' + (payload.page || ''),
    'Submitted at: ' + (payload.submittedAt || ''),
  ].join('\n');

  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: subject,
    body: body,
  });
}

function sendNewsletterEmail(payload) {
  const subject = 'New ERP newsletter signup';
  const body = [
    'A new newsletter signup has been submitted.',
    '',
    'Email: ' + (payload.email || ''),
    'Page: ' + (payload.page || ''),
    'Submitted at: ' + (payload.submittedAt || ''),
  ].join('\n');

  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: subject,
    body: body,
  });
}

function output(body) {
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}
```

Deploy:

- `Deploy` -> `New deployment`
- Type: `Web app`
- Execute as: `Me`
- Who has access: `Anyone`
- Copy the `Web app URL`

When prompted, authorise the script so it can use both:
- `SpreadsheetApp`
- `MailApp`

## 3) Configure Cloudflare environment variables

In Cloudflare Pages project settings (`Settings` -> `Environment variables`), add:

- `GOOGLE_APPS_SCRIPT_URL` = your web app URL
- `LEAD_WEBHOOK_SHARED_SECRET` = optional secret string

Set `ASSESSMENT_WEBHOOK_URL` to override `GOOGLE_APPS_SCRIPT_URL` for assessment submissions.

## 4) Frontend endpoint config

Default frontend endpoints are already set to:

- `PUBLIC_ASSESSMENT_ENDPOINT=/api/assessment`
- `PUBLIC_NEWSLETTER_ENDPOINT=/api/newsletter`

You generally do not need to change these.

## 5) Cloudflare Pages build settings

- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `web`

## 6) Local development note

`astro dev` does not run Cloudflare Pages Functions directly.

For local UI testing, forms will show an error unless you set temporary public endpoints.
In production on Cloudflare Pages, assessment requests use Apps Script and newsletter requests use the Brevo confirmation flow described above.
