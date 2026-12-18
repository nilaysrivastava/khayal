#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { KhayalStack } from '../lib/khayal-stack.js';

/**
 * Khayal CDK app. The project's selected Region is ap-southeast-2 (Sydney)
 * under the new AWS experience: Regional resources MUST be created there
 * and nowhere else (CloudFront is global and allowed). The Region is
 * therefore pinned here, not taken from the CLI default. Account comes
 * from CDK_DEFAULT_ACCOUNT (set by the CLI profile).
 */
const app = new cdk.App();
new KhayalStack(app, 'KhayalStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'ap-southeast-2',
  },
  description: 'Khayal — winter digital twin of one room (Sydney, ap-southeast-2)',
});
