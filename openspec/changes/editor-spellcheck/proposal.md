## Why
No editor shows spelling mistakes: CodeMirror sets `spellcheck="false"` on its content by default and the shared setup never overrode it.

## What Changes
- The shared editor setup asks the browser to check spelling (`spellcheck="true"`).
- Autocorrect stays off, so org syntax (drawers, timestamps, links, keywords) is never rewritten.

## Capabilities
- Modified: `note-editor`
