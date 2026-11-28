#!/usr/bin/env node
// CompForge command line. Runs the TypeScript sources directly (Node 23.6+ strips the types).
import { runCli } from '../src/cli.ts';

process.exitCode = runCli(process.argv.slice(2));
