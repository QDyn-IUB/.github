/**
 * QDyn Zotero -> GitHub sync trigger (Google Apps Script).
 *
 * Every CHECK_EVERY_MINUTES minutes, asks Zotero whether the QDyn group library has changed.
 * Only if it has, starts the "Sync Zotero BibTeX" workflow in QDyn-IUB/group-methods.
 * An unchanged library costs nothing on GitHub.
 *
 * Script properties (Project Settings -> Script Properties):
 *   ZOTERO_API_KEY  read-only key with access to the QDyn group
 *   GITHUB_TOKEN    fine-grained token: only QDyn-IUB/group-methods, "Actions: Read and write"
 *   LAST_VERSION    set automatically; delete it to force a sync on the next run
 *
 * Setup: add the two properties, then run installTrigger() once.
 */

const ZOTERO_GROUP_ID = '6802527';
const GITHUB_REPO = 'QDyn-IUB/group-methods';
const WORKFLOW_FILE = 'sync-bib.yml';
const BRANCH = 'main';

// How often to check Zotero, in minutes. Apps Script allows only 1, 5, 10, 15 or 30.
// After changing it, run installTrigger() once to apply the new interval.
const CHECK_EVERY_MINUTES = 5;

function checkZotero() {
  const props = PropertiesService.getScriptProperties();
  const lastVersion = props.getProperty('LAST_VERSION');

  // Ask Zotero for the library version; it answers 304 if nothing changed since lastVersion.
  const headers = {
    'Zotero-API-Key': props.getProperty('ZOTERO_API_KEY'),
    'Zotero-API-Version': '3',
  };
  if (lastVersion) headers['If-Modified-Since-Version'] = lastVersion;

  const resp = UrlFetchApp.fetch(
    `https://api.zotero.org/groups/${ZOTERO_GROUP_ID}/items?limit=1&format=versions`,
    { headers: headers, muteHttpExceptions: true }
  );
  const code = resp.getResponseCode();
  if (code === 304) return; // library unchanged
  if (code !== 200) {
    throw new Error(`Zotero returned HTTP ${code}: ${resp.getContentText().slice(0, 200)}`);
  }

  const newVersion = header_(resp, 'Last-Modified-Version');
  if (!newVersion) throw new Error('Zotero response had no Last-Modified-Version header.');

  // Start the GitHub workflow.
  const gh = UrlFetchApp.fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ ref: BRANCH }),
      headers: {
        Authorization: `Bearer ${props.getProperty('GITHUB_TOKEN')}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      muteHttpExceptions: true,
    }
  );
  const ghCode = gh.getResponseCode();
  if (ghCode < 200 || ghCode >= 300) {
    throw new Error(`GitHub returned HTTP ${ghCode}: ${gh.getContentText().slice(0, 200)}`);
  }

  // Remember the version only after GitHub accepted the request, so a failure retries next run.
  props.setProperty('LAST_VERSION', newVersion);
  console.log(`Zotero library changed (${lastVersion || 'none'} -> ${newVersion}); sync started.`);
}

/** Run once to (re)install the timer, after setup or after changing CHECK_EVERY_MINUTES. */
function installTrigger() {
  if (![1, 5, 10, 15, 30].includes(CHECK_EVERY_MINUTES)) {
    throw new Error(`CHECK_EVERY_MINUTES must be 1, 5, 10, 15 or 30 (got ${CHECK_EVERY_MINUTES}).`);
  }
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'checkZotero')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkZotero').timeBased().everyMinutes(CHECK_EVERY_MINUTES).create();
  console.log(`Checking Zotero every ${CHECK_EVERY_MINUTES} minute(s).`);
}

/** Case-insensitive response header lookup. */
function header_(resp, name) {
  const all = resp.getAllHeaders();
  const key = Object.keys(all).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? String(all[key]) : null;
}
