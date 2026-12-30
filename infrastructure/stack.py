"""Everything for the Magnolia Meadows HOA app, in one stack.

Self-contained: its own small Cognito user pool (password only, no MFA), DynamoDB table
for meeting minutes, a private documents bucket, a Lambda with a PDF layer, an API
Gateway, and a private S3 bucket for the site files.

There is no CloudFront distribution here. The site is served at
https://test.ledgeracuity.com/hoa by the Ledger Acuity TEST distribution, which has a
/hoa* behavior pointing at the site bucket (see BookkeepingFrontend-test in the other
project). The bucket policy below lets only that distribution read it. The two projects
share only the bucket name and the distribution id, both fixed text.
"""
import os

from aws_cdk import (
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
    aws_apigateway as apigw,
    aws_cognito as cognito,
    aws_dynamodb as ddb,
    aws_iam as iam,
    aws_lambda as lambda_,
    aws_logs as logs,
    aws_s3 as s3,
)
from constructs import Construct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_ORIGIN = "http://localhost:5173"
IGNORE = ["__pycache__", "*.pyc", ".pytest_cache"]


class HoaStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, *, site_origin: str, distribution_id: str,
                 from_email: str, **kwargs):
        super().__init__(scope, construct_id, **kwargs)
        origins_allowed = [site_origin, LOCAL_ORIGIN]

        # --- Data: meeting minutes (the Association's records: retained and protected) ---
        table = ddb.Table(
            self, "HoaTable",
            partition_key=ddb.Attribute(name="pk", type=ddb.AttributeType.STRING),
            sort_key=ddb.Attribute(name="sk", type=ddb.AttributeType.STRING),
            billing_mode=ddb.BillingMode.PAY_PER_REQUEST,
            point_in_time_recovery_specification=ddb.PointInTimeRecoverySpecification(point_in_time_recovery_enabled=True),
            deletion_protection=True,
            removal_policy=RemovalPolicy.RETAIN,
            encryption=ddb.TableEncryption.AWS_MANAGED,
        )

        # --- Documents: the posted HOA documents and the generated minutes PDFs ---
        docs_bucket = s3.Bucket(
            self, "DocumentsBucket",
            bucket_name=f"hoa-documents-{self.account}-{self.region}",
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            encryption=s3.BucketEncryption.S3_MANAGED,
            enforce_ssl=True,
            versioned=True,
            removal_policy=RemovalPolicy.RETAIN,
            lifecycle_rules=[s3.LifecycleRule(noncurrent_version_expiration=Duration.days(365))],
        )

        # --- Site files: private bucket, read only by the test distribution ---
        # The name is fixed text so the other project can point at it without a
        # cross-stack reference.
        site_bucket = s3.Bucket(
            self, "SiteBucket",
            bucket_name=f"hoa-site-{self.account}-{self.region}",
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            encryption=s3.BucketEncryption.S3_MANAGED,
            enforce_ssl=True,
            removal_policy=RemovalPolicy.DESTROY,
            auto_delete_objects=True,
        )
        site_bucket.add_to_resource_policy(iam.PolicyStatement(
            sid="AllowTestDistributionRead",
            principals=[iam.ServicePrincipal("cloudfront.amazonaws.com")],
            actions=["s3:GetObject"],
            resources=[site_bucket.arn_for_objects("*")],
            conditions={"StringEquals": {
                "AWS:SourceArn": f"arn:aws:cloudfront::{self.account}:distribution/{distribution_id}"}},
        ))

        # --- Sign-in: its own small pool, password only (no MFA) ---
        pool = cognito.UserPool(
            self, "Members",
            user_invitation=cognito.UserInvitationConfig(
                email_subject="Your Magnolia Meadows HOA account",
                email_body=(
                    "You have been added to the Magnolia Meadows HOA site.<br><br>"
                    "Sign in at <a href=\"" + site_origin + "/hoa/\">" + site_origin + "/hoa/</a><br>"
                    "Email: {username}<br>Temporary password: {####}<br><br>"
                    "You will be asked to choose a new password."
                ),
            ),
            self_sign_up_enabled=False,
            sign_in_aliases=cognito.SignInAliases(email=True),
            auto_verify=cognito.AutoVerifiedAttrs(email=True),
            standard_attributes=cognito.StandardAttributes(
                fullname=cognito.StandardAttribute(required=False, mutable=True),
                email=cognito.StandardAttribute(required=True, mutable=True),
            ),
            mfa=cognito.Mfa.OFF,
            password_policy=cognito.PasswordPolicy(min_length=12, require_lowercase=True,
                                                   require_uppercase=True, require_digits=True, require_symbols=True),
            account_recovery=cognito.AccountRecovery.EMAIL_ONLY,
            removal_policy=RemovalPolicy.RETAIN,
            deletion_protection=True,
        )
        # The app has its own sign-in form that talks to Cognito directly (no hosted page).
        client = pool.add_client(
            "WebClient",
            generate_secret=False,
            auth_flows=cognito.AuthFlow(user_password=True),
            prevent_user_existence_errors=True,
            id_token_validity=Duration.hours(1),
            access_token_validity=Duration.hours(1),
            refresh_token_validity=Duration.days(30),
            enable_token_revocation=True,
        )

        # --- Backend ---
        log_group = logs.LogGroup(
            self, "FunctionLogs", retention=logs.RetentionDays.THREE_MONTHS, removal_policy=RemovalPolicy.DESTROY)
        pdf_layer = lambda_.LayerVersion(
            self, "PdfLayer",
            code=lambda_.Code.from_asset(os.path.join(ROOT, "backend", "layers", "pdf"), exclude=IGNORE),
            compatible_runtimes=[lambda_.Runtime.PYTHON_3_12],
            description="fpdf2 + fontTools + defusedxml (core fonts only, no Pillow)",
        )
        fn = lambda_.Function(
            self, "HoaFunction",
            runtime=lambda_.Runtime.PYTHON_3_12,
            handler="handler.handler",
            code=lambda_.Code.from_asset(os.path.join(ROOT, "backend", "function"), exclude=IGNORE),
            layers=[pdf_layer],
            timeout=Duration.seconds(30),
            memory_size=512,
            log_group=log_group,
            environment={
                "HOA_TABLE": table.table_name,
                "ALLOWED_ORIGINS": ",".join(origins_allowed),
                "USER_POOL_ID": pool.user_pool_id,
                "HOA_FROM_EMAIL": from_email,
                "SITE_URL": f"{site_origin}/hoa/",
                "DOCS_BUCKET": docs_bucket.bucket_name,
            },
        )
        table.grant_read_write_data(fn)
        docs_bucket.grant_read_write(fn)
        # The app can list, add, edit, remove and reset the passwords of its own members (this pool only).
        fn.add_to_role_policy(iam.PolicyStatement(
            actions=["cognito-idp:ListUsers", "cognito-idp:AdminCreateUser", "cognito-idp:AdminDeleteUser",
                     "cognito-idp:AdminSetUserPassword", "cognito-idp:AdminUpdateUserAttributes"],
            resources=[pool.user_pool_arn],
        ))
        # Minutes and temporary-password emails go out from one verified address. SES v2 SendEmail
        # needs "*" as the resource, so the From address is pinned with a condition instead.
        fn.add_to_role_policy(iam.PolicyStatement(
            # SendRawEmail is what SES checks for the minutes email (a raw message with the PDF attached).
            actions=["ses:SendEmail", "ses:SendRawEmail"],
            resources=["*"],
            conditions={"StringEquals": {"ses:FromAddress": from_email}},
        ))

        api = apigw.RestApi(
            self, "Api",
            deploy_options=apigw.StageOptions(stage_name="prod", throttling_rate_limit=10, throttling_burst_limit=20),
            default_cors_preflight_options=apigw.CorsOptions(
                allow_origins=origins_allowed,
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=["Content-Type", "Authorization"],
            ),
            endpoint_types=[apigw.EndpointType.REGIONAL],
            # Do not touch the account-wide API Gateway logging role (other projects own it).
            cloud_watch_role=False,
        )
        # Authorizer errors (401/403) need CORS too, or the browser hides them and the
        # app cannot tell that the session has expired.
        for kind, rtype in (("Unauthorized", apigw.ResponseType.UNAUTHORIZED), ("Denied", apigw.ResponseType.ACCESS_DENIED)):
            api.add_gateway_response(
                f"{kind}Cors", type=rtype,
                response_headers={"Access-Control-Allow-Origin": f"'{site_origin}'"},
            )
        authorizer = apigw.CognitoUserPoolsAuthorizer(self, "Authorizer", cognito_user_pools=[pool])
        opts = dict(authorizer=authorizer, authorization_type=apigw.AuthorizationType.COGNITO)
        api_root = api.root.add_resource("api")
        for name in ("hoa", "users"):
            route = api_root.add_resource(name)
            route.add_method("GET", apigw.LambdaIntegration(fn), **opts)
            route.add_method("POST", apigw.LambdaIntegration(fn), **opts)

        # --- Outputs (the publish script writes these into the frontend build) ---
        CfnOutput(self, "SiteUrl", value=f"{site_origin}/hoa/")
        CfnOutput(self, "ApiUrl", value=api.url.rstrip("/"))
        CfnOutput(self, "UserPoolId", value=pool.user_pool_id)
        CfnOutput(self, "ClientId", value=client.user_pool_client_id)
        CfnOutput(self, "SiteBucketName", value=site_bucket.bucket_name)
        CfnOutput(self, "DocumentsBucketName", value=docs_bucket.bucket_name)
        CfnOutput(self, "TableName", value=table.table_name)
        CfnOutput(self, "FunctionName", value=fn.function_name)
