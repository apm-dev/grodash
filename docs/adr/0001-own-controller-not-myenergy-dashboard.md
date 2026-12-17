# Write our own controller instead of sandboxing myenergy-dashboard

An open-source dashboard (fariborz0015/myenergy-dashboard, MIT) already talks to the INFINITY 1000 over BLE. We chose not to run it. Making it trustworthy would have meant auditing a Next.js/NestJS monorepo and its whole dependency tree, then fencing it in with Docker and a dedicated browser profile, and its frontend JavaScript would still hold Bluetooth access to a battery with real loads attached. The protocol turned out to be small: one GATT characteristic, unauthenticated, a handful of commands. Writing our own is cheaper than establishing trust in theirs, and every Frame we send is one we reviewed.

We read its `packages/protocol` source (pinned at commit `1ae615b41bbd350433baca0d180d0cf7fc5ad093`) as reference material only. No code from it is copied in or executed, and every protocol fact taken from it must be confirmed against Frames captured from our own Power Station before we rely on it.
