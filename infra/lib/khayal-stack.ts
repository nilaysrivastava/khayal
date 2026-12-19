import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import type { Construct } from 'constructs';

/**
 * Khayal stack, deployed to ap-southeast-2 (KhayalStack, 18 Dec 2026);
 * see infra/README.md for the exact commands.
 *
 * Region: ap-southeast-2 (Sydney), the project's selected Region under the
 * new AWS experience. All Regional resources live there; CloudFront is
 * global and explicitly allowed. Sydney is not a downgrade:
 *  - Bedrock Nova Lite `amazon.nova-lite-v1:0` is in-Region in Sydney
 *    (no APAC inference profile needed).
 *  - Polly Kajal (neural, hi-IN) is supported in Sydney.
 * Still to smoke-test live after deploy: one Nova Lite Converse call and
 * one Kajal synthesis (model access may need enabling in the Bedrock
 * console first). The handler's verifier + labelled template/text
 * fallbacks cover either failing, never a silent fallback.
 *
 * Frontend hosting: CloudFront was denied on this brand-new project
 * ("account must be verified"), so the app is served over HTTPS by API
 * Gateway + a small site Lambda that reads the built app from the site
 * bucket (WristHeat's pattern), same origin as the API, no fake HTTPS.
 * The S3 website endpoint stays as a plain-HTTP mirror. The bucket is synced
 * from frontend/dist via scripts/deploy-frontend.sh (kept out of CDK so
 * synth never depends on a frontend build existing).
 */
export class KhayalStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    const here = dirname(fileURLToPath(import.meta.url));
    const backendDir = join(here, '..', '..', 'backend');

    // Room facts, consent rules, nightly runs (idempotent: PK roomId, SK date),
    // confirmations, calibration history, audit log, single table.
    const table = new dynamodb.Table(this, 'KhayalTable', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const voiceBucket = new s3.Bucket(this, 'VoiceBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      lifecycleRules: [{ expiration: cdk.Duration.days(30) }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const familyAlerts = new sns.Topic(this, 'FamilyAlerts');

    // Production auth: Cognito user pool, email sign-in, in-page SRP auth
    // via amazon-cognito-identity-js (no hosted UI, no client secret).
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'khayal-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 8,
        requireUppercase: true,
        requireLowercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const userPoolClient = userPool.addClient('WebClient', {
      generateSecret: false,
      authFlows: { userSrp: true }, // + ALLOW_REFRESH_TOKEN_AUTH (CDK adds it)
      disableOAuth: true, // in-page SRP only, no hosted UI
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    // Simulation + Night Watch agent. Bundled with esbuild from
    // backend/src/handler.ts (engine/ is pulled in by relative import;
    // AWS SDK v3 clients are bundled too, so the Lambda never depends on
    // the runtime's SDK version). Requires `npm install` in backend/ and
    // infra/ before synth/deploy.
    const simulateFn = new NodejsFunction(this, 'SimulateFn', {
      entry: join(backendDir, 'src', 'handler.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      depsLockFilePath: join(backendDir, 'package-lock.json'),
      projectRoot: backendDir,
      bundling: {
        format: OutputFormat.CJS,
        target: 'node22',
        minify: true,
        sourceMap: false,
        externalModules: [],
      },
      environment: {
        KHAYAL_REGION: 'ap-southeast-2',
        TABLE_NAME: table.tableName,
        USER_POOL_ID: userPool.userPoolId,
        VOICE_BUCKET: voiceBucket.bucketName,
        SNS_TOPIC_ARN: familyAlerts.topicArn,
        USE_BEDROCK: '1',
        // Reported by GET /health. Invoke returns "Operation not allowed" on this
        // new account (verified 18 and 19 Dec 2026); change when access is granted.
        BEDROCK_INVOKE_STATUS: 'blocked: NOT_AUTHORIZED on this AWS account',
        BEDROCK_MODEL_ID: 'amazon.nova-lite-v1:0',
        USE_POLLY: '1',
        POLLY_VOICE_ID: 'Kajal',
        POLLY_ENGINE: 'neural',
        POLLY_LANGUAGE: 'hi-IN',
      },
    });

    // Least privilege: only the DynamoDB item ops the handler performs,
    // only this table; only put/get voice objects in this bucket.
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query',
        'dynamodb:UpdateItem', 'dynamodb:DeleteItem',
        'dynamodb:Scan', // scheduled 6pm run lists stored rooms (filter USER#/ROOM#)
      ],
      resources: [table.tableArn],
    }));
    // DELETE /me only: remove the caller's own Cognito user (username
    // derived from JWT claims in the Lambda), this pool only.
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminDeleteUser'],
      resources: [userPool.userPoolArn],
    }));
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['s3:PutObject', 's3:GetObject'],
      resources: [voiceBucket.arnForObjects('*')],
    }));
    familyAlerts.grantPublish(simulateFn);
    // Bedrock Converse/Invoke on the Sydney in-Region Nova Lite model only.
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [`arn:aws:bedrock:${this.region}::foundation-model/amazon.nova-lite-v1:0`],
    }));
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['polly:SynthesizeSpeech'],
      resources: ['*'], // Polly does not support resource-level permissions here
    }));

    const integration = new HttpLambdaIntegration('SimulateIntegration', simulateFn);
    const api = new apigwv2.HttpApi(this, 'KhayalApi', {
      corsPreflight: {
        allowOrigins: ['*'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT, apigwv2.CorsHttpMethod.DELETE,
        ],
        allowHeaders: ['content-type', 'authorization'],
      },
      createDefaultStage: false,
    });
    // Protect the Bedrock/Polly budget from a runaway client.
    api.addStage('DefaultStage', {
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 10, burstLimit: 20 },
    });
    api.addRoutes({ path: '/simulate', methods: [apigwv2.HttpMethod.POST], integration });
    api.addRoutes({ path: '/health', methods: [apigwv2.HttpMethod.GET], integration });
    // Amma's page: public but token-scoped (128-bit random, revocable). No account, no app.
    api.addRoutes({ path: '/amma/{token}', methods: [apigwv2.HttpMethod.GET], integration });
    api.addRoutes({ path: '/amma/{token}/reply', methods: [apigwv2.HttpMethod.POST], integration });
    // Authenticated per-user routes: Cognito JWT authorizer (ID token;
    // audience = app client id). Lambda scopes all data by claims.sub.
    const jwtAuthorizer = new HttpJwtAuthorizer(
      'CognitoJwtAuthorizer',
      `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`,
      { jwtAudience: [userPoolClient.userPoolClientId] },
    );
    const authRoutes: Array<[string, apigwv2.HttpMethod[]]> = [
      ['/me', [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE]],
      ['/me/profile', [apigwv2.HttpMethod.PUT]],
      ['/me/rooms', [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST]],
      ['/me/rooms/{id}', [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE]],
      ['/me/history', [apigwv2.HttpMethod.POST]],
      ['/me/export', [apigwv2.HttpMethod.GET]],
      ['/me/simulate', [apigwv2.HttpMethod.POST]],
      ['/me/rooms/{id}/amma-link', [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE]],
    ];
    for (const [path, methods] of authRoutes) {
      api.addRoutes({ path, methods, integration, authorizer: jwtAuthorizer });
    }

    // Escalation chain (Amma -> wait -> family -> backup) as a state machine.
    // Honest status: deployed, but no route starts it yet, tonight's
    // escalation is Amma's one-tap reply recorded in-app (POST /amma/{token}/reply).
    // SMS/WhatsApp delivery for Indian numbers is the step that would start it.
    const notify = (id: string, step: string) => new tasks.LambdaInvoke(this, id, {
      lambdaFunction: simulateFn,
      payload: sfn.TaskInput.fromObject({ kind: 'escalation-notify', step }),
      payloadResponseOnly: true,
    });
    const escalation = new sfn.StateMachine(this, 'Escalation', {
      stateMachineName: 'khayal-escalation',
      definitionBody: sfn.DefinitionBody.fromChainable(
        notify('NotifyAmma', 'amma')
          .next(new sfn.Wait(this, 'WaitForAmmaAck', { time: sfn.WaitTime.duration(cdk.Duration.minutes(20)) }))
          .next(notify('NotifyFamily', 'family'))
          .next(new sfn.Wait(this, 'WaitForFamilyAck', { time: sfn.WaitTime.duration(cdk.Duration.minutes(20)) }))
          .next(notify('NotifyBackup', 'backup'))
          .next(new sfn.Succeed(this, 'EscalationDone')),
      ),
      timeout: cdk.Duration.hours(2),
    });
    // Literal ARN (fixed state machine name) instead of grantStartExecution:
    // a Ref here would create a CloudFormation circular dependency
    // (Lambda role policy -> state machine -> Lambda).
    simulateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['states:StartExecution'],
      resources: [`arn:aws:states:${this.region}:${this.account}:stateMachine:khayal-escalation`],
    }));

    // Nightly 18:00 IST simulation + 08:00 IST morning check-in (UTC cron).
    new events.Rule(this, 'NightlySimulation', {
      schedule: events.Schedule.cron({ hour: '12', minute: '30' }), // 18:00 IST
      targets: [new targets.LambdaFunction(simulateFn, {
        event: events.RuleTargetInput.fromObject({ kind: 'scheduled', slot: 'evening' }),
      })],
    });
    new events.Rule(this, 'MorningCheckin', {
      schedule: events.Schedule.cron({ hour: '2', minute: '30' }), // 08:00 IST
      targets: [new targets.LambdaFunction(simulateFn, {
        event: events.RuleTargetInput.fromObject({ kind: 'scheduled', slot: 'morning' }),
      })],
    });

    // Frontend: S3 website hosting in Sydney. CloudFront was attempted
    // first (18 Dec 2026) and denied: "Your account must be verified
    // before you can add new CloudFront resources" on this brand-new
    // project. S3 website hosting is the documented fallback; revisit
    // CloudFront once the project is verified.
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      websiteIndexDocument: 'index.html',
      websiteErrorDocument: 'index.html',
      publicReadAccess: true,
      blockPublicAccess: new s3.BlockPublicAccess({
        blockPublicAcls: true,
        ignorePublicAcls: true,
        blockPublicPolicy: false,
        restrictPublicBuckets: false,
      }),
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // HTTPS app: API Gateway + site Lambda reading the built app from the site bucket.
    const siteFn = new NodejsFunction(this, 'SiteFn', {
      entry: join(backendDir, 'src', 'site.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      depsLockFilePath: join(backendDir, 'package-lock.json'),
      projectRoot: backendDir,
      bundling: { format: OutputFormat.CJS, target: 'node22', minify: true, sourceMap: false, externalModules: [] },
      environment: { SITE_BUCKET: siteBucket.bucketName, KHAYAL_REGION: 'ap-southeast-2' },
    });
    siteBucket.grantRead(siteFn);
    const siteIntegration = new HttpLambdaIntegration('SiteIntegration', siteFn);
    api.addRoutes({ path: '/', methods: [apigwv2.HttpMethod.GET], integration: siteIntegration });
    api.addRoutes({ path: '/{proxy+}', methods: [apigwv2.HttpMethod.GET], integration: siteIntegration });

    new cdk.CfnOutput(this, 'AppUrl', { value: `${api.apiEndpoint}/`, description: 'HTTPS web app (API Gateway + site Lambda)' });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new cdk.CfnOutput(this, 'SimulateUrl', { value: `${api.apiEndpoint}/simulate` });
    new cdk.CfnOutput(this, 'HealthUrl', { value: `${api.apiEndpoint}/health` });
    new cdk.CfnOutput(this, 'SiteUrl', { value: siteBucket.bucketWebsiteUrl });
    new cdk.CfnOutput(this, 'SiteBucketName', { value: siteBucket.bucketName });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
    new cdk.CfnOutput(this, 'VoiceBucketName', { value: voiceBucket.bucketName });
    new cdk.CfnOutput(this, 'EscalationStateMachineArn', { value: escalation.stateMachineArn });
    new cdk.CfnOutput(this, 'FamilyAlertsTopicArn', { value: familyAlerts.topicArn });
  }
}
