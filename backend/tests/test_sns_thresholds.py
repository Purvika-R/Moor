from __future__ import annotations

import json

import boto3


def test_sns_notification_when_shelter_falls_below_threshold(client):
    # Create an SNS topic and subscribe an SQS queue inside moto to verify real SNS delivery
    sns = boto3.client("sns", region_name="us-east-1")
    sqs = boto3.client("sqs", region_name="us-east-1")
    topic_arn = sns.create_topic(Name="moor-test-alerts")["TopicArn"]
    queue_url = sqs.create_queue(QueueName="volunteer-inbox")["QueueUrl"]
    queue_arn = sqs.get_queue_attributes(QueueUrl=queue_url, AttributeNames=["QueueArn"])["Attributes"]["QueueArn"]
    sns.subscribe(TopicArn=topic_arn, Protocol="sqs", Endpoint=queue_arn)

    client.put(
        "/api/settings",
        json={
            "harbour_name": "Signal Point",
            "reservation_expiry_seconds": 30,
            "sns_topic_arn": topic_arn,
        },
    )
    cat = client.post("/api/categories", json={"name": "Blankets"}).json()
    size = client.post("/api/sizes", json={"name": "Twin"}).json()
    key = f"{cat['id']}::{size['id']}"

    # Initial stock (10) >= threshold (8) -> no alert yet
    shelter = client.post(
        "/api/shelters",
        json={
            "name": "Beacon Shelter",
            "berth_code": "B-01",
            "thresholds": {key: 8},
            "stock": {key: 10},
        },
    ).json()
    assert shelter["alerts_triggered"] == []

    # Consume 5 units -> stock becomes 5 (< threshold 8) -> SNS alert fired!
    adj = client.post(
        f"/api/shelters/{shelter['id']}/stock",
        json={"category_id": cat["id"], "size_id": size["id"], "delta": -5, "reason": "Evening intake"},
    )
    assert adj.status_code == 200
    adj_data = adj.json()
    assert len(adj_data["alerts_triggered"]) == 1
    assert adj_data["alerts_triggered"][0]["status"] == "published"
    assert adj_data["alerts_triggered"][0]["current_stock"] == 5
    assert adj_data["alerts_triggered"][0]["threshold"] == 8

    # Verify SQS actually received the SNS message
    msgs = sqs.receive_message(QueueUrl=queue_url, MaxNumberOfMessages=5).get("Messages", [])
    assert len(msgs) == 1
    sns_envelope = json.loads(msgs[0]["Body"])
    payload = json.loads(sns_envelope["Message"])
    assert payload["event"] == "SHELTER_LOW_STOCK"
    assert payload["shelter_id"] == shelter["id"]
    assert payload["current_stock"] == 5
    assert payload["threshold"] == 8

    # Verify /api/alerts returns the logged alert
    alerts = client.get("/api/alerts").json()
    assert len(alerts) == 1
    assert alerts[0]["sns_message_id"] is not None
