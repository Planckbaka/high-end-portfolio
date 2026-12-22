---
title: "Bounded Retries for Flaky RPCs: Deadlines, Idempotency, and Retry Budgets"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry is a second attempt at the same operation, not a substitute for a deadline. Bound attempts, classify errors, and keep the extra load inside a budget the caller can still wait for."
lang: "en"
tags: ["rpc", "retries", "deadlines", "idempotency", "reliability"]
featured: false
draft: true
---

## A timeout is not a retry policy

An RPC fails. The client waits, sends the same request again, and eventually receives a response. That sequence looks like recovery. It can also be a second copy of work the server already finished, a thundering herd against a recovering replica, or a chain of nested retries that outlives the original caller.

The useful questions are narrower than “should we retry?” Ask which failures are transient. Ask whether repeating the operation is safe. Ask how many attempts remain inside the caller’s deadline. Ask how much extra traffic the system will tolerate when many clients fail together.

This note is a design sketch for those questions. It is not a measurement of a production RPC stack, and it does not prescribe a particular framework. The examples use Go and Python only to make the control flow inspectable.

## Classify the failure before repeating the call

Not every error is a candidate for retry. A malformed request, an authorization failure, and a missing resource will fail again if the request is unchanged. Retrying them spends latency and quota without changing the outcome.

Transient failures are different. A connection reset, a brief overload, a replica restart, or a deadline that expired while a healthy server was still working can succeed on a later attempt. The client still cannot observe the server’s private state. A timeout after the request left the process is an unknown outcome, not proof that the work never started.

A practical classifier is therefore conservative:

| Observation | Retry? | Reason |
|---|---|---|
| Invalid argument, unauthenticated, not found | No | The same request will fail again |
| Explicit overload with a retry hint | Yes, after the hint | The server named a recoverable condition |
| Connection failure before a response | Yes, if the operation is retry-safe | The request may never have been processed |
| Deadline exceeded | Maybe | The work may have completed after the caller stopped waiting |
| Success | No | Repeating a successful mutating call is a new operation |

The table is a starting contract. A service that returns the same status for “please retry” and “this will never succeed” forces every client to guess.

## Idempotency is the permission to retry a mutation

A read can usually be repeated. A payment, a reservation, or a “create if absent” write cannot be treated as a read. If the first attempt committed and the acknowledgment was lost, a naive second attempt creates a duplicate effect.

Give mutating RPCs a stable operation identity that the server stores with the effect. The client reuses that identity on every attempt of the same logical operation. The server returns the original result when it sees the identity again. The identity is useful only when its storage and the side effect share a consistency boundary the service can actually honor. A cache written after the effect still leaves a window in which a retry can duplicate the work.

Retries without that contract belong only on operations the service has declared safe to repeat. “The handler looks idempotent” is not a declaration. Document the rule next to the RPC, and test the duplicate path.

## Bound attempts, backoff, and the overall deadline

An unbounded retry loop converts a flaky dependency into a stuck caller. Cap the number of attempts. Cap the wait between attempts. Cap the whole operation with a deadline that includes every attempt and every sleep.

Exponential backoff reduces the chance that synchronized clients retry in lockstep. Add jitter so that a shared failure does not produce a shared retry schedule. Honor a server-provided delay when one is present; a client that ignores `Retry-After` or an equivalent hint is choosing its own load.

The deadline is the outer bound. If 800 milliseconds remain and the next backoff would consume 500 milliseconds, the client should not start an attempt that cannot finish. Propagate the remaining budget to the server. A nested service that grants itself a fresh timeout on every hop can exceed the original caller’s useful waiting time.

```go
func callWithRetry(ctx context.Context, attempt func(context.Context) error) error {
	const maxAttempts = 3
	backoff := 50 * time.Millisecond
	var last error
	for i := 0; i < maxAttempts; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		last = attempt(ctx)
		if last == nil || !retryable(last) {
			return last
		}
		if i == maxAttempts-1 {
			break
		}
		timer := time.NewTimer(backoff)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
		backoff *= 2
	}
	return last
}
```

The sketch omits jitter, retry classification details, and idempotency keys on purpose. Those belong in the real client. What the sketch does show is the shape: a finite loop, a context check before each attempt, and a wait that still observes cancellation.

## Keep retries inside a budget the fleet can survive

Per-request attempt limits do not bound fleet load. If every client retries twice, a dependency that is already failing can receive three times the original request rate. That amplification can keep the dependency down.

A retry budget limits extra attempts relative to successful traffic, or relative to a token bucket owned by the client process. When the budget is exhausted, the client fails fast and surfaces the original error. Fast failure is preferable to a retry storm that delays recovery.

Hedged requests are a related but distinct tool. A hedge sends a second attempt before the first has failed, hoping to cut tail latency. Hedges also multiply load, and they need the same idempotency and cancellation rules. Use them only when the latency win is measured and the extra work is affordable. They are not a default retry policy.

## Observe attempts, not only final errors

A dashboard that records only the last status of each RPC hides the cost of recovery. Count attempts, retries, budget rejections, and successes that arrived on a later try. Record the deadline remaining when a retry started. A rising success rate with a collapsing retry budget is a different incident from a rising success rate with almost no retries.

Correlate retries with the operation identity, not with a freshly generated request identifier on each attempt. Otherwise the first timeout and the later success look like unrelated calls, and duplicate effects become hard to reconstruct.

Do not log request bodies, credentials, or model prompts as the join key. A stable operation identifier is enough to connect the attempts.

## Test the unknown outcome

Unit tests that always fail the first call and succeed the second prove the loop can iterate. They do not prove the client handles the interesting case: the server applied the mutation, the client saw a timeout, and the retry must not apply it again.

Add a controlled test in which the first attempt commits and then drops the response. The client should retry with the same identity. The server should return the stored result. A second test should exhaust the deadline during backoff and confirm that no further attempt starts. A third should classify a permanent error and confirm that the loop stops immediately.

These tests are evidence about the client’s state machine. They are not a claim about packet loss rates or production tail latency.

## References

- [gRPC retry design](https://github.com/grpc/proposal/blob/master/A6-client-retries.md), for attempt limits, backoff, and retryable status codes.
- [Go context](https://pkg.go.dev/context), for deadline propagation across a call chain.
- [Microservice boundaries](/articles/art-of-microservices), for partial failure and idempotency at a service edge.
- [Bounded concurrency in Go](/articles/go-bounded-concurrency), for admission control that must not be confused with a client retry loop.
