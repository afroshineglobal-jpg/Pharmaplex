# 0005. On the shared VPS, the host Nginx is the only public edge

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: Implementation architecture, section 12 (adapted by the approved P0A design)

## Context

VPS 129.121.148.223 also serves soulharb.com, vms.afroshineglobal.com and
estatium.afroshineglobal.com through the host Nginx on ports 80 and 443.
PharmaPlex must never affect them.

## Decision

PharmaPlex containers publish no public ports. The host Nginx proxies the
PharmaPlex hostnames to a PharmaPlex gateway on `127.0.0.1` (reserved range
18000 to 18999). PharmaPlex owns only `pharmaplex-*` vhost files and `ppx_`
global names, uses its own PostgreSQL, Redis and MinIO containers, and never
changes the Docker daemon or another site's configuration.

## Consequences

The other sites keep running whatever PharmaPlex does. Every host Nginx change
must pass `nginx -t` before a reload. Guard checks of the three sites run
before and after every deploy.
