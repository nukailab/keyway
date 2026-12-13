# Service status

The service status page is optional. Set KEYWAY_MONITORING_JSON in the API's
private environment to an operator-controlled Prometheus base URL and target list.

```json
{"url":"http://prometheus.example.test:9090","targets":[{"id":"library","name":"Library backend","memberName":"Library"},{"id":"internal","name":"Internal service"}]}
```

Use a restricted read-only endpoint on the service network. Never expose it to the
browser. The blackbox scrape job must have job="keyway-probes" and a stable id per
target. Use unique IDs and a scrape interval below 120 seconds. Missing, non-finite
and stale success samples yield unknown. An unreachable metrics server yields an
unavailable response. No probes, DNS records or alerts are created by this setting.

Members see only explicitly provided memberName values and current state. Omit
memberName to hide a target. Administrators can view 24-hour, 7-day and 30-day
history, latency and incidents. Responses use separate in-process caches for the
two audiences. The API accepts a known id and a fixed range, never a query or URL.

## Alertmanager

Set a dedicated random `ALERTMANAGER_WEBHOOK_TOKEN` (32–256 printable ASCII
characters without spaces) in the API secret store. Leave it unset to disable
ingestion. Route only trusted Alertmanager traffic to
`POST /api/v1/internal/alerts` over a private network using TLS. Supply the token
as a Bearer credential from a secret file. Use version 4 JSON, enable
`send_resolved`, and limit batches to at most 200 alerts and 256 KiB. Keep group
keys stable and use a distinct fingerprint for each resource. Avoid secrets in
labels or annotations. No browser cookie or member API token authorizes delivery.

Administrators can list active warning and critical groups at
`GET /api/v1/admin/alerts/active`. Critical transitions create an inbox entry
for active administrators only, even when push is enabled. There is no alert
email or web push. Resolution updates the existing entry, and retries of the
same firing are ignored. Resolved state is retained for 30 days. Check the
source in Alertmanager when delivery is interrupted.

## Private DSM telemetry in the NUK fork

For a single API replica with an existing environment-managed DSM connection,
`NUK_DSM_METRICS_ENABLED=true` enables a separate loopback listener on port 9307.
Only a private monitoring proxy should forward `GET /metrics/dsm` to it. Keep
the public listener closed to this path. The metrics endpoint has no built-in
authentication and must never be exposed directly. Do not copy the DSM
credentials to Grafana, Prometheus or a new workload. This option does not
enable account sync.

The API reads DSM once a minute and caches a snapshot for up to 150 seconds.
Scrapes do not trigger DSM requests. The four source gauges under `nuk_dsm_`
are `storage_up`, `io_up`, `smb_up` and `connections_up`. A failed source omits
its measurements. An incomplete connection list does not count as zero.
`nuk_dsm_up` indicates whether all four sources succeeded. Check the separate
Prometheus target health for transport failures.

Capacity, usage and free bytes aggregate DSM volumes. Volumes not reporting
normal are counted separately. Volume I/O and SMB2 command rates are DSM
snapshots, not cumulative counters. Missing SMB command data remains absent.
SMB service configuration and the number of matching connections do not prove
client reachability. No username, host, device label or file path is exported.
