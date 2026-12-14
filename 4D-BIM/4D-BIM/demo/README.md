# 4D BIM Dashboard – public demo

A **static, read-only** copy of one construction (`construction1`, "Duplex Residence - Block A") for clients.
Open the link → the 4D Viewer opens directly. No login, no backend, no database.

What works: 4D Viewer (colored 3D model, click any element or task for details, timeline slider and Play, floors, legend, focus), Schedule (Gantt), Dashboard (KPIs and charts). Every date from the start to the end of the schedule can be chosen. URLs keep the date and selection, so refresh / back / forward / sharing a link work.

Not included (by design): uploads, imports, task linking, settings, users. The data is a snapshot.

## Folder

```
demo/
  scripts/export_demo_data.py   makes the snapshot from the running main app
  web/                          Next.js static site (copy of the viewer, schedule, dashboard)
    public/demo-data/           the snapshot (model.glb, timeline, tasks, elements, day/*.json)
    Dockerfile, nginx.conf      container that serves the built site
```

All statuses, sentences and KPIs in the snapshot were calculated by the real backend; the demo only looks them up by date.

## 1. Refresh the snapshot (only when the data changes)

Needs the main local stack running (`docker compose up -d` in the project root).

```powershell
python demo\scripts\export_demo_data.py --today 2026-11-18
```

`--today` is the date shown as "Today" (the sample story is built for 18 Nov 2026). Options: `--construction`, `--api`, `--email`, `--password`.

## 2. Run it locally

```powershell
cd demo\web
docker build -t bim4d-demo .
docker run -d -p 8080:80 --name bim4d-demo bim4d-demo
```

Open http://localhost:8080. Stop: `docker rm -f bim4d-demo`.

Without Docker (exactly what Netlify / Render will serve):

```powershell
cd demo\web
npm install
npm run build                                  # → demo\web\out  (the whole website, ~5 MB)
python -m http.server 4000 --directory out     # test at http://localhost:4000
```

Only `web` is the website. `scripts` is needed only to refresh the snapshot (step 1); it is not deployed.

## 3. Deploy and share a link

The build output is plain files (about 5 MB), so any static host works. Pick one:

### A. EC2 (same as the main app)

On an EC2 instance with Docker and port 80/443 open (or behind the ALB):

```bash
docker build -t bim4d-demo demo/web        # or pull the image from ECR
docker run -d --restart always -p 80:80 --name bim4d-demo bim4d-demo
```

Link: `http://<public-ip>` or your domain (put HTTPS in front with the ALB + ACM certificate).

### B. Amazon S3 static website (cheapest, no server)

```bash
cd demo/web && npm install && npm run build
aws s3 mb s3://bim4d-demo-<name> --region ap-south-1
aws s3 website s3://bim4d-demo-<name> --index-document index.html --error-document 404.html
aws s3api put-public-access-block --bucket bim4d-demo-<name> \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false
aws s3api put-bucket-policy --bucket bim4d-demo-<name> --policy '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::bim4d-demo-<name>/*"}]}'
aws s3 sync out s3://bim4d-demo-<name> --delete
aws s3 cp s3://bim4d-demo-<name>/demo-data/model.glb s3://bim4d-demo-<name>/demo-data/model.glb \
  --content-type model/gltf-binary --metadata-directive REPLACE
```

Link: `http://bim4d-demo-<name>.s3-website.ap-south-1.amazonaws.com`. For HTTPS and a custom domain, put CloudFront in front (origin = the website endpoint).

This bucket is **public on purpose** (demo only). Use a separate bucket, never the application data bucket.

### C. Netlify

- **Drag and drop:** run `npm run build`, open app.netlify.com/drop and drop the `demo/web/out` folder. You get an HTTPS link immediately.
- **From Git:** *Add new site → Import from Git*, base directory `demo/web`. Build command and publish folder are read from `demo/web/netlify.toml` (`npm run build`, `out`).

### D. Render (Static Site)

*New → Static Site* → connect the repo, then:

| Field | Value |
|---|---|
| Root Directory | `demo/web` |
| Build Command | `npm install && npm run build` |
| Publish Directory | `out` |
| Environment | `NODE_VERSION=22` |

### E. AWS Amplify Hosting

*Deploy without Git* → upload a zip of the `demo/web/out` folder.

### Hosting under a sub-path

If the site is served from e.g. `https://example.com/4d-demo/`, build with the path set:

```powershell
$env:NEXT_PUBLIC_BASE_PATH="/4d-demo"; npm run build        # or: docker build --build-arg NEXT_PUBLIC_BASE_PATH=/4d-demo -t bim4d-demo .
```

## Notes

- Anyone with the link can see the model and data; share only data that may be public. The sample is the public buildingSMART Duplex model with invented schedule data.
- The demo is a separate copy of the viewer code. When the main viewer changes, copy the changed files from `frontend/src` again.
- Best in a desktop browser (Chrome / Edge). The 3D view needs WebGL.
