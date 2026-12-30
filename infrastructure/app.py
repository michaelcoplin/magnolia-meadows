import os

import aws_cdk as cdk

from stack import HoaStack

app = cdk.App()
HoaStack(
    app, "HoaMagnoliaMeadows",
    env=cdk.Environment(
        account=os.environ.get("CDK_DEFAULT_ACCOUNT"),
        region=os.environ.get("CDK_DEPLOY_REGION", "us-east-2"),
    ),
    # Where the app is served (path /hoa on the Ledger Acuity test site) and the
    # id of the test CloudFront distribution that serves it.
    site_origin=os.environ.get("HOA_SITE_ORIGIN", "https://test.ledgeracuity.com"),
    distribution_id=os.environ.get("HOA_DISTRIBUTION_ID", "EHNSSNX7XCXM6"),
    # Sender for minutes and temporary passwords. Must be on an SES identity verified in this
    # account and Region (the ledgeracuity.com domain identity already is).
    from_email=os.environ.get("HOA_FROM_EMAIL", "no-reply@ledgeracuity.com"),
)
app.synth()
