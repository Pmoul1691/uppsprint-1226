---
name: Private PDF extraction limits
description: Why untrusted transcript PDFs need process-level isolation in addition to parser limits.
---

Treat parser-level PDF decompression limits as defense in depth, not the complete resource boundary. Per-stream limits do not provide a cumulative budget across nested or repeatedly invoked Form XObjects.

**Why:** A small compressed PDF can cause pypdf to decode many independently bounded streams during text extraction. Counting only page content streams misses nested forms and can still allow excessive memory or CPU use.

**How to apply:** Keep untrusted PDF parsing behind hard memory, CPU, output-size, input-size, and wall-clock limits. Retain parser traversal and stream limits inside that boundary, and test both direct compressed streams and successful text extraction.