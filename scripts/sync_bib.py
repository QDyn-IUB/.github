"""Export the QDyn Zotero group library to BibTeX files in bib/.

Run by .github/workflows/sync-bib.yml. Uses only the Python standard library.
Fetches every file before writing any, so a failed run leaves the repository unchanged.
"""
import os
import urllib.request
from pathlib import Path

GROUP_ID = "6802527"
API_KEY = os.environ["ZOTERO_API_KEY"]
API = f"https://api.zotero.org/groups/{GROUP_ID}"
PAGE = 100

# Output file -> Zotero collection key (None = whole group library)
TARGETS = {
    "bib/qdyn_refs.bib": None,
    "bib/group_pubs.bib": os.environ["QDYN_PUBS_KEY"],
    "bib/group_reading.bib": os.environ["QDYN_READING_KEY"],
}


def fetch_bibtex(collection_key: str | None) -> str:
    base = f"{API}/collections/{collection_key}/items/top" if collection_key else f"{API}/items/top"
    entries = []
    start = 0
    while True:
        # Sort by dateAdded: editing an item leaves it in place, so diffs show only real changes.
        url = f"{base}?format=bibtex&limit={PAGE}&start={start}&sort=dateAdded&direction=asc"
        req = urllib.request.Request(
            url,
            headers={"Zotero-API-Key": API_KEY, "Zotero-API-Version": "3"},
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            total_header = resp.headers.get("Total-Results")
            chunk = resp.read().decode("utf-8").strip()

        # Without the item count, pagination could stop early and silently truncate the file.
        if total_header is None:
            raise RuntimeError(f"No Total-Results header from {url}; not writing a possibly partial file.")
        total = int(total_header)

        if chunk:
            entries.append(chunk)
        start += PAGE
        if start >= total:
            break

    # An empty result (e.g. a wrong collection key) would otherwise wipe the file.
    if not entries:
        raise RuntimeError(f"Zotero returned no entries for {base}; not overwriting with an empty file.")
    return "\n\n".join(entries) + "\n"


def main() -> None:
    contents = {path: fetch_bibtex(key) for path, key in TARGETS.items()}
    for out_path, text in contents.items():
        path = Path(out_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        n = sum(1 for line in text.splitlines() if line.startswith("@"))
        print(f"Wrote {out_path}: {n} entries")


if __name__ == "__main__":
    main()
