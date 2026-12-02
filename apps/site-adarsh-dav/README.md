# Adarsh D.A.V. Public School — public website

Next.js app for www.adarshdav.com: a multi-page school website (Home, About, Academics, Campus,
Admissions, Contact and the CBSE mandatory disclosure) in a bright, photo-led style taken from the
MotionSites "Learnly" design. The colours come from the school's emblem (marigold sun, navy book);
the fonts are Urbanist and Figtree, served from this site through `next/font`.

All text is in `src/content.ts`, taken from the school's previous site and its CBSE mandatory
disclosure. The school's photos were copied into `public/photos` (resized webp). The CBSE
documents (PDFs) are still linked from the previous site; copy them into `public/` before that
site is switched off. Set `NEXT_PUBLIC_ERP_URL` to show a "Parent login" link to the ERP.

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
| `NEXT_PUBLIC_ERP_URL`    | site    | ERP sign-in page; shows the Parent login link (optional)    |
| `API_CORS_ORIGINS`       | ERP API | add `http://localhost:3100` and `https://www.adarshdav.com` |

## Run

```bash
pnpm --filter @school-erp/api dev                 # ERP API on :4000
pnpm --filter @school-erp/site-adarsh-dav dev     # site on :3100
```
