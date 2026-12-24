#!/usr/bin/env node
/**
 * @fileoverview un-sdg-indicators-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
import { echoTool } from './mcp-server/tools/definitions/echo.tool.js';

await createApp({
  name: 'un-sdg-indicators-mcp-server',
  title: 'un-sdg-indicators-mcp-server',
  tools: [echoTool],
  resources: [],
  prompts: [],
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
});
