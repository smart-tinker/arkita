# Local help extensions

Arkita extension v1 is a local JSON data format for passive help cards. A package has no executable code, model access, network access or filesystem capabilities. This contract does not change the V4 model format or the automation library.

```json
{
  "format": "arkita-extension",
  "version": 1,
  "id": "example.view-help",
  "packageVersion": "1.0.0",
  "name": "Справка по представлениям",
  "description": "Локальные карточки о представлениях.",
  "editor": { "min": "0.8.0-alpha.1", "maxExclusive": "0.9.0-alpha.1" },
  "capabilities": ["help.cards"],
  "contribution": {
    "type": "help.cards",
    "cards": [
      { "id": "views.overview", "title": "Представления", "text": "Откройте представление через дерево модели." }
    ]
  }
}
```

## Validation

All fields shown are required. Unknown fields, duplicate JSON keys, unsafe keys and unknown capabilities or contribution types are rejected. The UTF-8 document must be at most 64 KiB. File readers must decode UTF-8 strictly before calling the text API.

Package and card IDs are ASCII, at most 80 characters, and match `[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*`. Card IDs must be unique within the package; the identity of a card is the pair of package ID and card ID. There must be 1–100 cards. Name, description, title and text are nonblank and limited to 200, 2000, 160 and 4096 UTF-16 code units respectively. Names and titles are single line. Text may contain tabs and line breaks; control characters, bidi overrides and unpaired surrogates are rejected.

Versions use Arkita's `M.m.p` or `M.m.p-alpha.N`, `-beta.N`, `-rc.N` syntax. Numeric components have at most nine digits, no leading zeros, and prerelease N starts at 1. Build metadata and other prerelease labels are not supported. Compare components numerically; alpha precedes beta, then rc, then the final release. The editor interval includes min and excludes maxExclusive. Prereleases are compared directly, including at the upper bound: 0.9.0-rc.1 is outside an interval ending at 0.9.0-alpha.1. See [VERSIONING.md](VERSIONING.md).

## API

The IO module exports `EXTENSION_FILE_LIMIT`, `readExtension(text)` and `extensionCompatibility(manifest, editorVersion)`. Reading validates the entire document and returns its manifest. Invalid JSON retains the shared JSON error code; contract errors use `EXTENSION_SCHEMA`, `EXTENSION_SIZE`, `EXTENSION_VERSION`, `EXTENSION_CAPABILITY` or `EXTENSION_CARD_ID`.

Compatibility validates the manifest and editor version and returns `{ compatible, reason }`. The reason is null, `EDITOR_TOO_OLD` or `EDITOR_TOO_NEW`. A valid but incompatible manifest can still be inspected.

## Host boundary

The planned host owns the extension registry independently of model files and automation settings. It must revalidate the original text and compare against its own application version before installation. Duplicate package IDs are rejected without replacing the existing pack. Validate the complete next registry before atomic persistence; publish the new snapshot only after success. Failed writes leave the previous registry active.

The planned Help view groups cards by package and renders all strings as text. It must not interpret markup, links, paths or commands. The host and UI integration are a separate step; this module only parses and checks data.
