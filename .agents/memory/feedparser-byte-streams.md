---
name: Remote RSS parsing
description: Why fetched RSS must be passed to feedparser as a byte stream.
---

Pass already-fetched RSS to feedparser in a byte stream, not as a raw string
or a text stream.

**Why:** feedparser accepts filenames as well as content. A large raw XML string
can trigger a filesystem lookup. The workspace's syscall supervisor can abort
the entire process with `path exceeds MAX_PATH`, before Python can catch the
usual filename error. A text stream is also insufficient because this parser's
encoding handling expects bytes.

**How to apply:** use an explicit byte stream for remote feed content and test
with a response larger than a filesystem path. Keep fetching and parsing
separate, and mock the upstream response in regression tests.
