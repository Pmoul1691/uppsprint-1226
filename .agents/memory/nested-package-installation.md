---
name: Nested package installation
description: Avoid creating an unintended root npm project when updating frontend dependencies.
---

The npm package installation helper targets the workspace root in this project, not the nested frontend directory.

**Why:** Installing a frontend package through the helper created a separate root package manifest instead of updating the existing frontend dependency tree.

**How to apply:** Edit the frontend manifest, then restart its existing workflow, which already installs dependencies in the frontend directory. Keep the root free of an unrelated npm project. Check installation-helper changes to runtime configuration and remove unrelated additions through the supported configuration tools.