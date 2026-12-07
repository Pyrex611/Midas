# midas-aem (Official Python SDK)

Synchronous and asynchronous (`httpx`) Python client for **MIDAS** — deliverability-first **B2B cold email outreach**, **Town Crier newsletters**, **tracked Artifacts**, **Sandbox testing**, and **HMAC webhook verification**.

- **Developer Portal:** [https://midas.pyrexxai.com/docs](https://midas.pyrexxai.com/docs)
- **MCP Server Docs:** [https://midas.pyrexxai.com/docs/mcp-server](https://midas.pyrexxai.com/docs/mcp-server)
- **Source Mirror:** [https://github.com/Pyrexx-AI/midas-python](https://github.com/Pyrexx-AI/midas-python)

<!-- mcp-name: io.github.Pyrexx-AI/midas -->

## Install

```bash
pip install midas-aem
```

## Sync Usage (Scripts & Backend Services)

```python
from midas_aem import MidasClient, verify_webhook_signature

client = MidasClient(
    api_key="midas_live_YOUR_SECRET_KEY",
    base_url="https://midas.pyrexxai.com",
)

# 1. Subscribe a lead to a Town Crier Gong channel (auto-triggers welcome lead magnet)
client.subscribe(
    email="founder@acme.com",
    name="Alex Mercer",
    gong_id="weekly-alpha",
    cadence="weekly",
    metadata={"is_developer": True},
)

# 2. Send a guarded Zero-Setup Sandbox test email to your account inbox
client.send_sandbox_test(subject="Hello from MIDAS Python SDK")

# 3. Verify inbound MIDAS CRM webhook HMAC-SHA256 signature
is_valid = verify_webhook_signature(raw_body, signature_header, webhook_secret)
```

## Async Usage (FastAPI / LangGraph / AI Agents)

```python
from midas_aem import AsyncMidasClient

async with AsyncMidasClient(
    api_key="midas_live_YOUR_SECRET_KEY",
    base_url="https://midas.pyrexxai.com",
) as client:
    stats = await client.get_stats()
    await client.dispatch_campaign("campaign_cuid_123")
    await client.enrich_lead("lead_cuid_456")
```

## License

Apache-2.0 — Pyrexx Technologies Inc.