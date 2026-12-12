# ANGKON DNS, Email Authentication and Certificate Change Sheet

> **Status: documentation only. No DNS change has been applied.** Every change in section 6 is a proposal that needs the owner's approval first.
> Domain: `angkon.net` (storefront on `www.angkon.net`). DNS host: Cloudflare.
> Verified: **2026-12-12 05:29 UTC**, read-only, against the authoritative nameserver `alberto.ns.cloudflare.com` (CAA through Cloudflare's public DNS-over-HTTPS; certificate through a TLS connection to `angkon.net:443`).

## How to read this document

| Label | Meaning |
|---|---|
| **VERIFIED** | Read from live DNS or the live certificate at the time above. Re-run section 8 before relying on it. |
| **ASSUMPTION** | A reasonable inference that was not proven. Check it before acting on it. |
| **RECOMMENDATION** | A suggested change. Nothing is applied until the owner approves. |

Do not paste API tokens, Cloudflare credentials or any secret into this file.

## 1. Summary

| Area | State (VERIFIED) | Action |
|---|---|---|
| DMARC | One record exists at `_dmarc.angkon.net`: `v=DMARC1; p=none;` (monitor only, no reports) | Optional: **edit** it to add reporting (P1). **Never add a second record.** |
| SPF | Apex has a Namecheap-forwarding SPF. `send.angkon.net` has Resend's SPF through a CNAME. | No change. |
| DKIM | `resend._domainkey.angkon.net` has a public key. | No change. |
| MX | Six MX records on the apex, including `receive-apne1.forge.rmta.net` at priority 9. | **Investigate** (P3). Do not edit yet. |
| CAA | No CAA record on `angkon.net` or `www.angkon.net`. | **Optional**, and not recommended now (P2). |
| Certificate | Let's Encrypt, `*.angkon.net` + `angkon.net`, valid 2026-12-02 to 2027-03-02. | Monitor renewal. |

## 2. Current authoritative DNS records (VERIFIED)

Nameservers: `alberto.ns.cloudflare.com`, `asa.ns.cloudflare.com`. SOA serial at the time: `2421932227`. All TTLs below are 300 seconds.

### 2.1 Mail and authentication records

| Name | Type | Value | Purpose |
|---|---|---|---|
| `angkon.net` | TXT | `v=spf1 include:spf.efwd.registrar-servers.com ~all` | SPF for the apex (Namecheap forwarding) |
| `_dmarc.angkon.net` | TXT | `v=DMARC1; p=none;` | DMARC policy (monitor only) |
| `resend._domainkey.angkon.net` | TXT | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCXG5uzlhe5Mbm8AqaRXVdSzVgCAkm15q7AJq8R1Hj8K…` (public key, shortened here) | DKIM public key for Resend |
| `send.angkon.net` | CNAME | `send.forge.rmta.net` | Sending (return-path) subdomain |
| `send.forge.rmta.net` | TXT (through the CNAME) | `v=spf1 ip4:52.3.252.119 ip4:44.222.39.36 ip4:199.249.231.0/24 ~all` | SPF for `send.angkon.net` |
| `send.forge.rmta.net` | MX (through the CNAME) | `10 feedback.forge.rmta.net` | Bounce / feedback address |

### 2.2 MX records on `angkon.net`

| Priority | Host |
|---|---|
| **9** | `receive-apne1.forge.rmta.net` |
| 10 | `eforward1.registrar-servers.com` |
| 10 | `eforward2.registrar-servers.com` |
| 10 | `eforward3.registrar-servers.com` |
| 15 | `eforward4.registrar-servers.com` |
| 20 | `eforward5.registrar-servers.com` |

A lower number is tried first, so the priority-9 host receives mail before the Namecheap forwarders. See P3.

### 2.3 Other records

| Name | Type | Value |
|---|---|---|
| `angkon.net` | TXT | `facebook-domain-verification=c82us1ogm8zgy1u7zn8v7dcvzpt1a2` (Meta domain verification) |
| `angkon.net` | TXT | `google-site-verification=cgGlLCJ149GwHAUGYqtkk3fa_E_jgOP6wmNZ1biEO-U` (Google verification) |
| `angkon.net` and `www.angkon.net` | A | `104.21.24.49`, `172.67.216.213` (Cloudflare proxy addresses) |
| `angkon.net` | AAAA | `2606:4700:3035::6815:1831`, `2606:4700:3032::ac43:d8d5` |
| `_dmarc.www.angkon.net` | TXT | none (see 3.1) |
| `angkon.net`, `www.angkon.net` | CAA | none |

Leave the two verification TXT records in place. Removing them can break Meta and Google Search Console ownership.

## 3. Email authentication status

### 3.1 DMARC (VERIFIED)
- Exactly **one** DMARC record exists, at `_dmarc.angkon.net`: `v=DMARC1; p=none;`.
- It has no `rua=` address, so no reports are collected.
- There is no `_dmarc.www.angkon.net` record. An automated scanner reported "DMARC: false" for `www.angkon.net`. That finding comes from checking the `www` host. The policy is published at the main domain, so treat the finding as a false alarm (ASSUMPTION based on how DMARC falls back to the organisational domain; confirm with a real test email, section 8.4).

### 3.2 SPF (VERIFIED, with one ASSUMPTION)
- Apex SPF authorises Namecheap email forwarding only. It does **not** list Resend.
- Resend sends from the `send.angkon.net` return-path, which has its own SPF through the CNAME.
- ASSUMPTION: this split is intentional, so the apex SPF does not need Resend. Do not merge or change SPF without a test email first. A domain must have only one SPF record.

### 3.3 DKIM (VERIFIED)
- `resend._domainkey.angkon.net` returns a public key (`p=MIGf…`). The selector name matches Resend.
- ASSUMPTION: the signing domain is `angkon.net`, so DKIM aligns with the `From: orders@angkon.net` address and DMARC passes. Confirm with 8.4.

### 3.4 Who runs the mail (ASSUMPTION)
- Sending: Resend. Evidence: the `resend._domainkey` selector, and the project reads `RESEND_API_KEY` and `EMAIL_FROM=ANGKON Orders <orders@angkon.net>`.
- Incoming mail: Namecheap email forwarding (the `eforward*.registrar-servers.com` MX records, and its SPF include).
- `forge.rmta.net` appears in Resend's own sending records, so it is probably Resend infrastructure. This was not confirmed with Resend.

## 4. Certificate (VERIFIED)

| Item | Value |
|---|---|
| Issuer | Let's Encrypt (intermediate `YE1`) |
| Names | `angkon.net`, `*.angkon.net` |
| Valid from / to | 2026-12-02 / 2027-03-02 |
| Served for | `angkon.net` and `www.angkon.net` (same certificate) |

- ASSUMPTION: the certificate is Cloudflare Universal SSL. Evidence: Cloudflare nameservers and Cloudflare proxy IP addresses. Cloudflare can change its certificate authority without notice, so do not assume Let's Encrypt is permanent.
- Renewal is automatic and normally runs about 30 days before expiry. Check Cloudflare **SSL/TLS → Edge Certificates** if the expiry date gets within 14 days.

## 5. Existing configuration versus proposed changes

| ID | Item | Existing (VERIFIED) | Proposed | Priority |
|---|---|---|---|---|
| P1 | DMARC reporting | `v=DMARC1; p=none;` | Edit the same record to add `rua=` | Optional, low risk |
| P2 | CAA | none | Add CAA records | **Optional**, not recommended now |
| P3 | Resend receiving / priority-9 MX | MX 9 `receive-apne1.forge.rmta.net` | **Further investigation required.** No change proposed. | Needs a decision |
| P4 | SPF, DKIM, other MX | as in section 2 | No change | none |

## 6. Proposed changes in detail

> Rules for every change: take a screenshot or copy of the existing record first, change **one** record at a time, wait 5 minutes, then run the checks in section 8. Do not apply any of this without approval.

### P1. Add reporting to the existing DMARC record (optional)

| Field | Value |
|---|---|
| Action | **Edit** the existing TXT record. Do **not** click "Add record" for this name. |
| Type / Name | `TXT` / `_dmarc` |
| Current content | `v=DMARC1; p=none;` |
| New content | `v=DMARC1; p=none; rua=mailto:<REPORT-MAILBOX>; fo=1` |
| TTL | Auto (the zone uses 300 s) |

- **Purpose:** receive daily summary reports of who sends mail as `@angkon.net`.
- **Decision needed:** `<REPORT-MAILBOX>` (the owner chooses the address). A dedicated mailbox or a mail filter is better, because reports arrive as many small XML emails.
- **Impact:** none on delivery. `p=none` never blocks or moves a message.
- **Risk:** low. The main risk is a typo or a second DMARC record. Two DMARC records make receivers ignore both.
- **Rollback:** edit the record back to exactly `v=DMARC1; p=none;`, then run 8.2 and confirm there is one record.
- **Not now:** `p=quarantine` or `p=reject`. Consider `quarantine` only after reading reports for 2 to 4 weeks and confirming that every legitimate sender passes DKIM or SPF alignment.

### P2. CAA records (optional, not recommended now)

| Field | Value |
|---|---|
| Action | Add CAA records. None exist today. |
| Type / Name | `CAA` / `@` |
| Flags / Tag | `0` / `issue` |
| Value | `letsencrypt.org` is the current issuer (VERIFIED). **The full list of authorities Cloudflare may use is NOT verified in this document.** Confirm it in Cloudflare's current documentation before adding anything. |

- **Purpose:** only the listed certificate authorities may issue certificates for the domain.
- **Impact:** if the certificate authority Cloudflare uses at renewal is not listed, renewal can fail and visitors see a certificate error.
- **Risk:** medium. A wrong record can take HTTPS down at the next renewal.
- **Benefit:** low. The security scanner rates it Info.
- **Recommendation:** skip it. If it is wanted later, ask Cloudflare's CAA support first, add the records in a quiet period, and test renewal readiness.
- **Rollback:** delete the CAA records that were added. This takes effect within the TTL.

### P3. Resend receiving / priority-9 MX (further investigation required)

- **Observation (VERIFIED):** `angkon.net` has `MX 9 receive-apne1.forge.rmta.net`, ahead of the Namecheap forwarders (10 to 20).
- **Possible meaning (ASSUMPTION):** inbound mail for `@angkon.net` (for example a customer replying to `orders@angkon.net`) goes to this host first, which may be Resend receiving. Mail may then not reach the Namecheap forwarding.
- **Not known:** whether "Receiving" is enabled for `angkon.net` in Resend, whether anything handles that mail, and whether anyone relies on mail sent to `@angkon.net`.
- **Questions to answer:**
  1. In Resend, open **Domains → angkon.net**. Is receiving turned on? Was this intended?
  2. Does `contact@`, `orders@` or any other `@angkon.net` address need to reach a real inbox?
  3. Send a test mail from an outside account to an `@angkon.net` address that should forward. Does it arrive?
- **Decision outcomes (none applied):**
  - Receiving is wanted: keep the record, make sure Resend forwards or handles the mail.
  - Receiving is not wanted: the priority-9 MX is a candidate for removal after the Resend setting is checked.
- **Rollback if the record is ever removed:** re-create `MX` / name `@` / `receive-apne1.forge.rmta.net` / priority `9` / TTL Auto. Keep a copy of the record before touching it.
- **Do not edit any MX record until this is investigated and approved.**

### P4. No change: SPF, DKIM, other MX
Leave `angkon.net` SPF, `resend._domainkey`, `send.angkon.net` and the Namecheap MX records as they are. Do not merge SPF records.

## 7. Risk summary

| ID | Risk | Likelihood | Effect if wrong | Rollback time |
|---|---|---|---|---|
| P1 | Typo or duplicate DMARC record | Low | Receivers ignore DMARC (no worse than monitoring today) | About 5 min |
| P2 | Missing certificate authority | Medium | HTTPS errors at renewal | About 5 min, but the outage can last until the next issue attempt |
| P3 | Removing the wrong MX | Medium | Inbound mail lost | About 5 min after the record is restored |

## 8. Verification commands (Cloudflare authoritative nameservers)

Use PowerShell. The nameservers are `alberto.ns.cloudflare.com` and `asa.ns.cloudflare.com`.

### 8.1 Confirm the nameservers
```powershell
Resolve-DnsName angkon.net -Type NS -Server 1.1.1.1 -DnsOnly | Where-Object Type -eq 'NS' | Select-Object NameHost
```

### 8.2 DMARC, SPF and DKIM (there must be exactly one DMARC record)
```powershell
$auth = 'alberto.ns.cloudflare.com'
Resolve-DnsName _dmarc.angkon.net -Type TXT -Server $auth -DnsOnly | Where-Object Type -eq 'TXT' | Select-Object Name, TTL, @{n='Value';e={$_.Strings -join ''}}
Resolve-DnsName angkon.net -Type TXT -Server $auth -DnsOnly | Where-Object Type -eq 'TXT' | Select-Object @{n='Value';e={$_.Strings -join ''}}
Resolve-DnsName resend._domainkey.angkon.net -Type TXT -Server $auth -DnsOnly | Where-Object Type -eq 'TXT' | Select-Object @{n='Value';e={$_.Strings -join ''}}
```

### 8.3 MX and the sending subdomain
```powershell
Resolve-DnsName angkon.net -Type MX -Server $auth -DnsOnly | Where-Object Type -eq 'MX' | Select-Object Preference, NameExchange | Sort-Object Preference
Resolve-DnsName send.angkon.net -Type TXT -Server 1.1.1.1 -DnsOnly
```

### 8.4 End-to-end mail check
Send a test order email (for example a COD test order on a test setup with `SAFE_TEST_EMAIL` set). In Gmail open the message menu, then **Show original**. Confirm `SPF: PASS`, `DKIM: PASS` and `DMARC: PASS`.

### 8.5 CAA (Windows `nslookup` cannot query CAA, so use DNS-over-HTTPS)
```powershell
(Invoke-RestMethod -Uri 'https://cloudflare-dns.com/dns-query?name=angkon.net&type=CAA' -Headers @{accept='application/dns-json'}) | ConvertTo-Json -Depth 5
```
No `Answer` field means there are no CAA records.

### 8.6 Certificate issuer and expiry
```powershell
$c = New-Object Net.Sockets.TcpClient('angkon.net',443)
$s = New-Object Net.Security.SslStream($c.GetStream(), $false, {$true})
$s.AuthenticateAsClient('angkon.net')
$x = New-Object Security.Cryptography.X509Certificates.X509Certificate2($s.RemoteCertificate)
"$($x.Issuer) | $($x.NotBefore.ToString('yyyy-MM-dd')) to $($x.NotAfter.ToString('yyyy-MM-dd'))"
$c.Close()
```

## 9. Change log

| Date (UTC) | Change | By | Approved by |
|---|---|---|---|
| 2026-12-12 | Document created from read-only checks. No DNS change applied. | Claude Code | n/a |
