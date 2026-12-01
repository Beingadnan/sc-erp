# Adarsh D.A.V. Public School — public website

Next.js app for www.adarshdav.com, built from the MotionSites "Book Library" (Folio Room) design:
twelve 3D hardcover "chapters" of the school orbit the headline (drag to throw, scroll to spin,
click to open, search, filter, grid), followed by the full site — about, leaders, academics,
campus and gallery, rules and uniform, admissions, CBSE disclosure and contact.

All content is in `src/content.ts`, taken from the school's current site and its CBSE mandatory
disclosure. Photos and PDFs are still served from the current site (`www.adarshdav.com/uploads/…`);
copy them into `public/` before the old site is switched off.

## Connected to the ERP

The admission enquiry form posts to the ERP's public endpoint
`/api/v1/public/schools/<slug>/inquiries`. This app forwards `/api/v1/public/schools/*` to the
ERP API (rewrite locally, `src/proxy.ts` with the visitor's IP in production). Enquiries appear
in the ERP under **Admissions → Inquiries** with source "website".

The school must exist in the ERP with the address (slug) `adarsh-dav`, and the ERP API must allow
this site's origin in `API_CORS_ORIGINS`.

| Variable                 | Where   | Value                                                       |
| ------------------------ | ------- | ----------------------------------------------------------- |
| `ERP_API_URL`            | site    | ERP API, e.g. `http://localhost:4000`                       |
| `PROXY_SHARED_SECRET`    | site    | same secret as the ERP API (production only)                |
| `NEXT_PUBLIC_ERP_SCHOOL` | site    | ERP school slug (default `adarsh-dav`)                      |
| `NEXT_PUBLIC_SITE_URL`   | site    | public URL, for canonical/OG tags (default adarshdav.com)   |
| `API_CORS_ORIGINS`       | ERP API | add `http://localhost:3100` and `https://www.adarshdav.com` |

## Run

```bash
pnpm --filter @school-erp/api dev                 # ERP API on :4000
pnpm --filter @school-erp/site-adarsh-dav dev     # site on :3100
```
