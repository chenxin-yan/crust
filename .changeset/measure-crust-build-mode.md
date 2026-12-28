---
"@crustjs/cli": patch
---

Distinguish cancelled runs from failures in optional CLI telemetry. Include the host OS family and, for planned builds, the runtime and artifact kind. The CLI shows an updated notice before reporting these fields. Existing opt-outs still apply.
