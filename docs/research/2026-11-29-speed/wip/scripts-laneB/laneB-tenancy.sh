#!/usr/bin/env bash
psql -h localhost -p 54353 -U postgres -q -c "drop database if exists frata_proof with (force)" -c "create database frata_proof" postgres
cd /home/user/frata/.claude/worktrees/agent-aefbbd2d277ff9158
ADMIN_URL=postgres://postgres@localhost:54353/frata_proof npm run -s verify:tenancy 2>&1 | grep -E "FAIL|ERROR|passed|error" | tail -8
