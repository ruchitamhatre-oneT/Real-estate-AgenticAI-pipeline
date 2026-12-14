#!/bin/bash
# Lambda entry point. The Lambda Web Adapter (layer) starts this script and
# forwards Function URL requests to http://127.0.0.1:8080 (our FastMCP server).
export PYTHONPATH=/var/task:$PYTHONPATH
exec python3 /var/task/re_lakehouse_server.py
