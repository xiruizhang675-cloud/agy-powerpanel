---
name: powerpanel
description: Open or focus the Agy Powerpanel live 4-mode AI theater in the Antigravity side pane (telemetry, retro CLI, IDE code theater, and Swarm Rebuild canvas).
---

# Open Agy Powerpanel

When the user invokes `/powerpanel` or asks to open Agy Powerpanel:

1. Call the MCP tool `open_powerpanel` on server `agy-powerpanel_powerpanel` (pass `mode` or `previewUrl`/`previewFile` only if the user specified one; otherwise pass `{}`).
2. Confirm briefly that Agy Powerpanel is open in the side pane.
