---
title: "Bounded Retries for Flaky RPCs"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry is a second request with a clock attached. Bound attempts, jitter, and the overall deadline, and retry only when the operation can survive a duplicate."
lang: "en"
tags: ["rpc", "retries", "timeouts", "idempotency"]
featured: false
draft: true
---

## A retry is another request, not a recovery spell

A client calls a remote procedure. The connection resets, the deadline expires, or the server returns a transient error. The first instinct is to try again. That instinct is useful only after the caller has named what "again" means: another attempt at the same logical operation, with a budget that can actually run out.

Without that budget, a flaky dependency becomes a traffic amplifier. Each timeout produces another call. Each call occupies a connection, a worker, and a slice of the remaining deadline. If many clients share the same failure window, they retry together and keep the dependency overloaded after the original fault has passed. The retry policy then participates in the outage.

This note treats retries as a client-side control loop. It does not describe a production incident, and it does not claim measured availability gains. The useful questions are local and reviewable: which errors are eligible, how many attempts may run, how long the caller is willing to wait, and whether repeating the operation is safe.

## Classify the failure before choosing a delay

Not every unsuccessful RPC should be retried. A validation error will fail again with the same arguments. An authorization failure will not become valid because the client waited two hundred milliseconds. A not-found result may be the correct answer. Retrying those outcomes wastes the caller's budget and can hide a bug in the request itself.

Transient failures are different. A connection that never completed, a server that asked the client to try later, or a deadline that expired while the peer was restarting may succeed on a later attempt. Even then, the client must distinguish "the request never left" from "the request may have been applied." A timeout is an observation about the client's wait, not a proof that the server did nothing.

Write the classification down. Eligible errors, ineligible errors, and uncertain outcomes should be separate cases in code and in tests. A catch-all retry around every error is a policy that nobody can review.

## Bound attempts, delay, and the whole operation

A retry loop needs three independent limits.

The attempt limit caps how many times the client will issue the RPC. Two or three attempts are often enough for a brief blip. A larger number is a bet that the dependency will recover while the caller still cares. That bet should be explicit.

The delay between attempts gives the peer time to recover and desynchronizes clients. Immediate retries convert one failure into a burst. Exponential backoff increases the wait after each failure. Jitter spreads those waits so a fleet of clients does not wake on the same schedule. The delay is part of the operation's latency, so it belongs inside the caller's deadline rather than after it.

The overall deadline caps the entire logical call, including every attempt and every sleep. Without it, a loop with a generous per-attempt timeout can run far longer than the user, the upstream request, or the surrounding transaction can tolerate. When the remaining budget is smaller than the next delay plus a useful attempt, the loop should stop and return the last error.

```go
func callWithRetry(ctx context.Context, rpc func(context.Context) error) error {
	const maxAttempts = 3
	var last error
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		last = rpc(ctx)
		if last == nil || !retryable(last) || attempt == maxAttempts {
			return last
		}
		if err := sleepWithJitter(ctx, attempt); err != nil {
			return err
		}
	}
	return last
}
```

The sketch is intentionally small. A production helper also needs a per-attempt timeout derived from the remaining deadline, a cap on the backoff, and a way to record why the loop stopped. The important property is that every path out of the loop is a named stop: success, ineligible error, exhausted attempts, or canceled context.

## Retry only operations that can survive a duplicate

If the first attempt may have been applied, a second attempt is a duplicate. Reads and other operations that do not change durable state are usually safe to repeat. Writes are safe only when the server can recognize the same logical operation and return the original result.

That recognition is an idempotency contract. The client sends a stable key with every attempt of the same operation. The server stores the key with the outcome, or applies the write in a way that a second application is a no-op. Without that contract, a timeout after a successful charge, reservation, or enqueue can become two charges, two reservations, or two messages.

Hedging is a related idea with a stricter cost. The client starts a second attempt before the first has failed, hoping one of them returns quickly. Hedging can reduce tail latency for idempotent reads. It also doubles load on a dependency that may already be slow. Use it only with a concurrency limit and a cancellation path for the losing attempt.

## Keep retries from fighting admission control

A server that rejects excess work is protecting itself. If every rejected client retries immediately, the rejection becomes a queue made of other people's retry loops. The client should honor a retry-after hint when one is present, add jitter, and spend a shared retry budget rather than treating each RPC as an isolated loop.

A retry budget can be as simple as a token bucket per client or per dependency: successful calls refill tokens, retries consume them, and an empty bucket means the next failure is returned without another attempt. The budget makes overload visible. A spike in retry exhaustion is a signal that the dependency is unhealthy, not a reason to raise the attempt limit.

Cancellation still belongs to the caller. Sleeping between attempts must observe the context. An in-flight RPC must carry the same deadline. A retry that starts after the user has gone away is work nobody will read.

## Test the stop conditions, not a lucky sleep

A retry helper is easy to under-test because the happy path succeeds on the first call. The interesting cases are the stops.

Force the first attempt to return a retryable error and the second to succeed. Confirm that exactly two RPCs ran and that the delay was requested. Force every attempt to fail with a retryable error and confirm that the loop returns after the attempt limit. Pass a context that expires during backoff and confirm that no further RPC starts. Pass an ineligible error and confirm that the helper returns immediately.

For writes, add a test in which the first attempt is applied and then the client observes a timeout. The second attempt must reuse the same idempotency key. A mock that always fails before applying the write cannot catch a duplicate side effect.

Record attempt counts, retryable failures, exhausted budgets, and canceled waits as separate metrics. A falling error rate that coincides with a rising retry rate is not the same as a healthier dependency.

## The tradeoff: availability against duplicate work and load

Bounded retries convert some transient failures into successful calls. They also add latency, extra load, and the risk of repeating a side effect. Those costs are acceptable when the operation is classified, the budget is finite, and the server can tolerate a duplicate. They are not acceptable as a default wrapper around every RPC.

Start with the contract: which failures may be retried, how the logical operation is identified, and when the caller must give up. Then implement the loop so those answers are visible in code, tests, and metrics. A flaky RPC is a fact of distributed systems. An unbounded retry is a choice.
