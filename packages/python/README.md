# midas-aem — Official Python SDK for MIDAS Cold Email & Newsletter Infrastructure

Synchronous and asynchronous (`asyncio`) Python client built on `httpx` for **MIDAS** (`https://midas.pyrexxai.com`) — unifying **multi-mailbox cold B2B outreach sequences**, **Town Crier newsletter channels**, **Zero-Setup Sandbox testing**, **smart Artifacts**, and **HMAC webhook verification**.

- **Docs:** [https://midas.pyrexxai.com/docs](https://midas.pyrexxai.com/docs)
- **Outbound API Reference:** [https://midas.pyrexxai.com/docs/outbound-api](https://midas.pyrexxai.com/docs/outbound-api)
- **OpenAPI 3.1 Spec:** [https://midas.pyrexxai.com/openapi.json](https://midas.pyrexxai.com/openapi.json)

## Install

```bash
pip install midas-aem
```

## Sync Quickstart

```python
from midas_aem import MidasClient, verify_webhook_signature

client = MidasClient(
    api_key="midas_live_...",
    base_url="https://midas.pyrexxai.com",
)

# 1. Subscribe a lead to a Town Crier Gong newsletter channel
client.subscribe(
    email="founder@acme.com",
    name="Alex Mercer",
    gong_id="weekly-alpha",
    cadence="weekly",
    metadata={"is_developer": True},
)

# 2. Send a guarded zero-setup sandbox test email to your own inbox
client.send_sandbox_test(subject="Hello from Python SDK")

# 3. Verify incoming MIDAS webhooks (HMAC-SHA256)
is_valid = verify_webhook_signature(raw_body, signature_header, webhook_secret)
```

## Async Usage (FastAPI / LangGraph / AI Agents)

```python
from midas_aem import AsyncMidasClient

async with AsyncMidasClient(
    api_key="midas_live_...",
    base_url="https://midas.pyrexxai.com",
) as client:
    stats = await client.get_stats()
    await client.dispatch_campaign("campaign_cuid_123")
    await client.enrich_lead("lead_cuid_456")
```