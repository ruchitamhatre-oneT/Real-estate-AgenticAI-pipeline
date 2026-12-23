# Builds mcp-server/dist/re-lakehouse-mcp.zip for the Lambda (python3.12, arm64). Does not deploy.
# Deploy (after review), same zip to both functions:
#   aws lambda update-function-code --function-name re-lakehouse-mcp    --zip-file fileb://mcp-server/dist/re-lakehouse-mcp.zip --publish
#   aws lambda update-function-code --function-name re-lakehouse-mcp-gw --zip-file fileb://mcp-server/dist/re-lakehouse-mcp.zip --publish
# Roll back: point the function at the previous published version, or re-upload the zip from before.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$build = Join-Path $root "build"
$dist = Join-Path $root "dist"
Remove-Item -Recurse -Force $build, $dist -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $build, $dist | Out-Null
python -m pip install --quiet --target $build --platform manylinux2014_aarch64 --implementation cp --python-version 3.12 --only-binary=:all: -r (Join-Path $root "requirements-lambda.txt")
Copy-Item (Join-Path $root "re_lakehouse_server.py"), (Join-Path $root "run.sh") $build
Compress-Archive -Path (Join-Path $build "*") -DestinationPath (Join-Path $dist "re-lakehouse-mcp.zip")
Remove-Item -Recurse -Force $build
Write-Host "Built $(Join-Path $dist 're-lakehouse-mcp.zip')"
