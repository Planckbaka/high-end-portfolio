---
title: "Bounded Retries for Flaky RPCs"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "Retry only operations that can safely be repeated, then cap attempts, delay, and the overall deadline. A small Go helper makes those bounds explicit."
lang: "en"
tags: ["retries", "RPC", "timeouts", "backoff", "idempotency"]
featured: false
draft: true
---

## A retry is a second request, not a recovery spell

An RPC fails. The client library retries. That sequence looks like reliability until the failure was a timeout after the server had already applied the write, or until every client in the fleet retries at the same instant and turns a brief outage into a stampede. A retry is another request with its own cost, its own side effects, and its own contribution to load. Treating it as an invisible repair step hides those facts.

This note isolates the client-side contract. The caller names which errors are retryable, how many attempts are allowed, how long to wait between them, and when the whole operation must stop. The helper does not invent those answers. It only enforces them.

## Decide what may be repeated

Retrying a read is usually safe: the same query can be issued again without changing durable state. Retrying a payment, a unique insert, or a non-idempotent RPC is not safe unless the server can recognize a duplicate. Timeouts are the hard case. The client does not know whether the server never received the request, received it and crashed before responding, or completed it and lost the reply. Without an idempotency key or a documented at-most-once guarantee, a retry can apply the effect twice.

Classify errors before writing a loop. Connection refused, a reset during handshake, and a clearly retryable status such as unavailable or resource exhausted are candidates. Invalid argument, unauthenticated, and not found are not. A deadline that the caller already spent is not a reason to start a new unbounded attempt. If the classification is uncertain, fail closed and surface the original error.

## Bound three quantities, not one

A useful retry policy bounds attempts, per-attempt time, and the overall deadline. Capping only the attempt count still allows a slow first call to consume the entire request budget and then start another slow call. Capping only the deadline still allows a tight loop of immediate retries to amplify load. All three limits have to be present.

Backoff with jitter belongs between attempts. Exponential growth without jitter synchronizes clients that failed together. Full jitter, which sleeps a random duration up to the current cap, is a simple default. The sleep itself must observe the caller's context. A canceled request should not wait out a backoff that nobody will use.

The overall deadline is the caller's, not the retry helper's. Each attempt should run under a child context that cannot outlive that deadline. When the deadline expires, the helper returns the last error rather than starting attempt N+1.

## A small Go loop

The following helper keeps the policy in one place. `Retryable` is supplied by the caller because only the caller knows the RPC's semantics.

```go
package retry

import (
	"context"
	"math/rand"
	"time"
)

type Policy struct {
	MaxAttempts int
	BaseDelay   time.Duration
	MaxDelay    time.Duration
	Retryable   func(error) bool
}

func Do(ctx context.Context, p Policy, fn func(context.Context) error) error {
	if p.MaxAttempts < 1 {
		p.MaxAttempts = 1
	}
	var last error
	delay := p.BaseDelay
	for attempt := 1; attempt <= p.MaxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			if last != nil {
				return last
			}
			return err
		}
		last = fn(ctx)
		if last == nil || p.Retryable == nil || !p.Retryable(last) {
			return last
		}
		if attempt == p.MaxAttempts {
			return last
		}
		sleep := delay
		if sleep > p.MaxDelay && p.MaxDelay > 0 {
			sleep = p.MaxDelay
		}
		if sleep > 0 {
			jitter := time.Duration(rand.Int63n(int64(sleep) + 1))
			timer := time.NewTimer(jitter)
			select {
			case <-ctx.Done():
				timer.Stop()
				return last
			case <-timer.C:
			}
		}
		if delay < p.MaxDelay || p.MaxDelay == 0 {
			delay *= 2
			if delay <= 0 {
				delay = p.MaxDelay
			}
		}
	}
	return last
}
```

`MaxAttempts` includes the first try. A policy of three therefore means one original call and at most two retries. Returning `last` after cancellation preserves the RPC failure that actually happened, which is more useful to logs than a bare context error. The helper does not retry panics, does not hedge, and does not retry after a successful return.

## Measure retries as load

Count original attempts and retry attempts separately. A rising retry rate with a stable success rate can mean the downstream is flaky. A rising retry rate with a falling success rate can mean the retries themselves are the outage. Pair those counters with the fraction of operations that exhausted their budget. Latency percentiles that exclude failed and retried work will look healthier than the system the user experienced.

Admission control and retries interact. A gateway that rejects overload with a retryable status invites every client to try again. Those clients need the same bounds described here, plus a retry budget that limits how much extra traffic retries may add. Without that budget, rejection becomes an amplifier.

## What this helper does not do

It does not make a non-idempotent write safe. It does not coordinate retries across replicas of the client. It does not replace a circuit breaker, which stops calling a dependency that is already failing, or a hedge, which starts a second attempt before the first has failed. Those tools solve different problems. First decide whether the operation may be repeated, then bound how often and how long the client is allowed to try.

## References

- [gRPC retry](https://github.com/grpc/grpc/blob/master/doc/retry.md) documents service-config retry policies and the requirement that methods be safe to retry.
- [The Go context package](https://pkg.go.dev/context) defines deadlines and cancellation that a retry loop must observe.
- Continue with [bounded concurrency in Go](/articles/go-bounded-concurrency), where admission control decides whether a request should enter the process at all.
