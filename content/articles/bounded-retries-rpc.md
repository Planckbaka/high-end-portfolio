---
title: "Bounded Retries for Flaky RPCs: Deadlines, Idempotency, and Retry Budgets"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry is a second attempt with a cost. Bound attempts, share a deadline, and refuse to retry work whose side effects cannot be named."
lang: "en"
tags: ["retries", "RPC", "deadlines", "idempotency", "backoff"]
featured: false
draft: true
---

## A retry is not free recovery

An RPC fails. The client waits a moment and sends the same request again. That pattern looks like resilience until the failure is correlated. A downstream that is already slow now receives the original load plus every in-flight retry. Timeouts fire, more retries start, and the caller spends its remaining budget waiting for work that the callee cannot finish.

The useful question is not whether retries exist. It is which failures may be attempted again, how many times, under whose deadline, and with what proof that repeating the call is safe. Unbounded retries convert a transient error into a self-inflicted overload. A bounded retry policy makes those limits explicit and inspectable.

This note treats a retry as a second attempt of a named operation. It does not invent a new transport. It states the contract a client must keep when the first attempt does not return a usable result.

## Classify the failure before sending again

Not every error is retryable. A malformed request, an authorization failure, and a missing resource will fail the same way on the next attempt. Retrying them wastes time and can hide a caller bug behind a generic timeout. A retryable failure is one where a later attempt has a realistic chance of succeeding without changing the request: a connection reset, a brief unavailability, a deadline that expired while the callee was restarting.

Even then, the client must know whether the first attempt may already have taken effect. A timeout is not proof that the server did nothing. The request may have been processed after the client stopped waiting. If the operation is not idempotent, a retry can apply the same side effect twice: a second charge, a second write, a second enqueue.

The contract therefore has two parts. The callee documents which operations are safe to repeat, usually by accepting an idempotency key that the caller generates once per logical operation. The caller retries only those operations, and only for classified transient errors. Everything else is returned to the application as a failure.

## Share one deadline across every attempt

Each attempt needs a timeout, but the caller also needs a single deadline for the whole operation. If the first attempt is allowed to consume the entire remaining time, there is no room for a retry. If each attempt is given a fresh full timeout, three retries can stretch a 200 ms budget into nearly a second of waiting.

A practical policy starts from the caller's remaining deadline. Reserve a slice for later attempts, cap the number of attempts, and abort when the deadline is gone even if attempts remain. Cancellation from the parent context must stop the current attempt and prevent the next one from starting. A retry loop that ignores cancellation continues work the caller has already abandoned.

Backoff belongs inside that deadline, not beside it. Immediate retries amplify load. A short exponential delay with jitter spreads attempts so that many clients do not wake at the same instant after a shared outage. The delay is skipped when the remaining deadline cannot absorb it. Sleeping past the deadline is just another way to fail late.

```go
func CallWithRetry(ctx context.Context, attempts int, call func(context.Context) error) error {
	if attempts < 1 {
		return errors.New("attempts must be positive")
	}
	var last error
	for i := 0; i < attempts; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		last = call(ctx)
		if last == nil || !retryable(last) {
			return last
		}
		if i == attempts-1 {
			break
		}
		delay := backoff(i)
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
	return last
}
```

The sketch is intentionally small. `retryable` is the classification function. `backoff` is bounded and jittered. The parent context is the deadline. The loop never starts an attempt after cancellation, and it never treats a non-retryable error as a reason to wait.

## Bound the retry rate, not only the attempt count

A per-call attempt limit is necessary and still incomplete. If every request is allowed three attempts, a 10% failure rate becomes a 30% increase in offered load, and a total outage becomes a threefold stampede. A retry budget caps retries as a fraction of successful traffic, or as a token bucket shared by the client. When the budget is exhausted, the client fails fast instead of adding more load.

Hedging is a related but distinct tool. A hedge sends a second attempt before the first has failed, hoping to cut tail latency. Hedges also multiply load. They belong behind the same budget and the same idempotency rules. Using hedges and retries together without a shared cap is how a client doubles traffic while believing it is being careful.

Admission control on the callee still matters. Retries from well-behaved clients can still arrive as a burst. The server should reject excess work quickly so that callers can spend their remaining deadline elsewhere, rather than holding connections until both sides time out.

## Make the outcome observable

A retry policy that cannot be measured cannot be tuned. Count original attempts and retry attempts separately. Record why a retry was skipped: non-retryable error, deadline exhausted, budget exhausted, or cancellation. Track the latency of the successful attempt and the latency of the whole operation, including backoff. A drop in error rate that is purchased with a large increase in p99 latency is not an unqualified improvement.

Logs should carry the idempotency key and the attempt number so that a duplicated side effect can be traced to a specific retry. Metrics should not collapse "failed after retries" into the same counter as "failed on the first attempt," because those two outcomes imply different remaining capacity.

## Keep the policy smaller than the incident

The durable rules are few. Retry only classified transient failures. Retry only operations whose side effects are safe to repeat. Bound attempts, backoff, and the shared retry budget. Honor one deadline and cancellation for the whole operation. Fail fast when any of those bounds is reached.

A flaky RPC will still fail. The goal of bounded retries is to recover the subset of failures that a second attempt can actually fix, without turning a partial outage into a full one.
