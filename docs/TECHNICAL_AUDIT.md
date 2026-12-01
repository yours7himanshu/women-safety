# How ProtectHerZone works today

Reviewed 1 December 2026 at commit `c8a21c6`. The initial main checkout was clean. Inventory covered 121 tracked paths, including configuration, manifests, tests and media. This is a source audit of the checkout. Production infrastructure, data volumes and successful delivery were unverified.

## Runtime map

```mermaid
flowchart LR
  B[React SPA] -->|VITE_BACKEND_URL| H[Hono Worker]
  B -->|alternative deployment| E[Express server]
  H --> A[Express handler adapter]
  A --> C[Controllers]
  E --> C
  C --> M[(MongoDB via Mongoose)]
  B -->|permission| G[Browser geolocation]
  B -->|tile requests and station query| O[OSM tiles and Overpass]
  H -->|coordinates| N[Nominatim]
  E --> N
  B -->|recipients and message| S[send-email on either backend]
  S -->|Gmail SMTP| R[Recipients fixed in SPA]
```

`frontend/src/main.jsx` mounts StrictMode and BrowserRouter. App.jsx supplies navigation, scroll reset, route table and footer. Page state uses React hooks. Browser storage drives session display. Vite, React 18 and Tailwind's Vite plugin build the client. Vercel rewrites deep links to index.html. Pages are eagerly imported. The separate admin app is a Vite starter counter. No operational admin workflows, installed-app manifest, service worker or native client were found.

## Journeys and API contracts

| User action and evidence | Actual behavior | Consequence |
|---|---|---|
| Home → Shop.jsx → login | Home and /shop decode the local access token and redirect on missing/undecodable data. Other routes mount directly. No expiry check in Shop. | Login adds friction to the home entry. Decoding is a UI check only. |
| SignUp.jsx, LoginSignUp.jsx → POST /api/v1/u/register or /login → userController.js | Joi normalizes email. Registration prechecks email, hashes password with bcryptjs cost 10 and saves User. Login compares the hash. Both return tokens. Login also sets HTTP-only cookies. SPA logs the login response and stores access token, username, ID and flag. | Keep server validation and hashing. Navbar logout removes only some browser keys and skips server logout. |
| POST /api/v1/u/refresh-token and DELETE /api/v1/u/logout | Accept cookie or body refresh token. Refresh issues only an access token. Logout records refresh token in a process-local Set. | Revocation can disappear on restart or another isolate. Existing access token persists until expiry. |
| /emergency → Emergency.jsx | Main button only invokes alert(). Separate links open dialler for 100 or 108. | Screen claims contacts and authorities were notified. No incident or network action backs this claim. |
| /familyDetails → FamilyContactForm.jsx | Submit calls a callback absent from App.jsx route. Contact model is empty. Express contact router references an undefined controller and is unmounted. | Saving fails and cannot affect recipients. |
| /userLocation → UserLocation.jsx | Requests initial fix and watches updates. Reverse-geocodes through GET /api/v1/proxy/reverse. Leaflet displays the point. Button sends address text through POST /send-email to three embedded recipients. | Address can be stale or absent. Watching locally supplies no live feed to contacts. Failure and delayed startup can create multiple watchers. Cleanup only clears last watch ID and leaves timer. |
| /detailDisplay → DetailDisplay.jsx | Reads a point, fetches address, sends coordinates, timestamp and map link to embedded recipients. Without coordinates, send starts acquisition then returns. Zero-valued coordinates fail truthiness check. | A second action can be needed. HTTP success drives an all-contacts success claim without per-recipient checks. |
| /policeStation → PoliceStation.jsx → MapWithPoliceStations.jsx | Direct Overpass query for police nodes within 5 km. Sorts by straight-line distance, links to external directions. Call button uses general police number. | Omits ways/relations. Empty and failed queries look like ongoing searches. Static “Protected” label implies a monitoring service. |
| /message, /contact, /community | Message renders sent label even without props. Contact form has no submission integration. Community shows sample posts and counts. | No receipt, monitored support inbox or reporting/moderation workflow. |
| Newsletter and doctor intake | POST /api/v1/u/submit-newsletter writes email to Offer. DoctorConsultant.jsx has a patient-form request but no App route. Public POST /api/v1/u/patient writes name, phone, email, problem and description. | Data collection survives even with no reachable clinical journey or retention workflow. |
| About, services, self-defence, donation | Informational pages, media and static UPI QR. | No evidence of settlement tracking, professional response or staffed service. |

User, Patient and Offer contain required strings. There is no declared unique email index, owner relationship to patient/offer, session collection, timestamped incident, contact record, recipient consent or disclosure history. User registration can race on read-before-create. No application coordinate collection was identified. Coordinates still leave the device through maps, geocoding, messages and directions.

## Runtime, cost and quality findings

- Worker routes in backend/worker.js adapt headers, cookies, parsed bodies and Express-style responses. String bindings are copied to process.env. The adapter connects before validation, then disconnects the shared Mongoose connection in finally. backend/src/db/db.js sets a pool of one. Overlapping requests can interfere; quantify with isolated load tests. Malformed JSON becomes an empty object.
- The adapter's promise resolves on next() or completion of an asynchronous handler that has sent a response. The synchronous terminal handler on the protected sample sends without either signal and can hang. Worker /health measures process liveness only. Express starts listening independently of DB readiness and shadows the second root handler. The runtimes differ on CORS, preflight methods and root behavior.
- backend/mongoose-edge.cjs relies on an internal Mongoose entry point. Nodemailer creates an unpooled transport per send. No delivery queue, retry ledger, timeout recovery, deduplication or reconciliation exists. The static DB lookup, mail and map dependencies currently share the user's interactive wait budget.
- LoginSignUp awaits axios without catch/finally. A rejected login or network error can leave the form in its loading state without guidance. Contact.jsx uses default GET form submission, which can serialize named fields into the URL. Prioritize both before collecting any more support or account data.
- Frontend uses both fetch and axios, duplicated geocode/alert code and console-only errors. Fixed 20rem SOS button plus padding risks overflow at 320px. Family labels lack explicit associations. Test keyboard, TalkBack, zoom, focus, reduced motion, dynamic statuses and language on device. No instrumented mobile or accessibility pass was performed.
- Eager pages, external fonts, a roughly 1.05 MB video and 1.55 MB image warrant a transfer waterfall. Repository size does not establish bytes actually downloaded on entry. Dynamic map imports and cancellable queries should follow measurement. Backend firebase-admin, multer and native bcrypt have no identified active integrations; hashing uses bcryptjs. Frontend chart packages and jsonwebtoken are removal candidates pending a clean build.
- .github/workflows/cloudflare-worker.yml runs on selected main pushes or manual dispatch, caches against backend/package-lock.json and uses npm ci. The local lockfile is ignored and absent from Git. A clean runner lacks its required input. CI provides DB and mail secrets to tests that can run without them. Test environment does not establish production Worker bindings. No tracked frontend CI, delivery alarm, restore drill or readiness check. DeepSource is configured, hosted results unknown.

## Local verification

Eight existing Worker tests passed in-process with DB URI variables removed. They cover root, liveness, preflight, missing route, invalid mail body, missing reverse query and invalid signup/login. They never establish a successful send, DB write or deployment. Node warned about module-type inference. Frontend lint could not find ESLint in the existing installation. No dependencies were installed. Browser rendering, successful authentication, production builds, external service availability and real-device behavior remain unverified.
