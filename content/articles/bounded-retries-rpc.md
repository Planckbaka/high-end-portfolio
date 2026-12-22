---
title: "Bounded Retries for Flaky RPCs: Deadlines, Idempotency, and Amplification"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry can recover a transient RPC failure only when attempts, time, and duplicate effects stay inside an explicit budget. Unbounded retries turn a flaky dependency into an overload."
lang: "en"
tags: ["rpc", "retries", "deadlines", "idempotency", "reliability"]
featured: false
draft: true
---

## A timeout is not a completed failure

An RPC that returns an error is easy to classify. An RPC that does not return is harder. The caller may have waited until a deadline, canceled the request, or lost the connection after the server already applied the effect. From the caller's point of view the operation is unfinished. From the server's point of view it may already be done.

That uncertainty is the reason retries exist, and it is also the reason retries are dangerous. A second attempt can succeed after a dropped packet. It can also apply a payment twice, enqueue a second job, or add load to a dependency that is already slow. Treating every unsuccessful wait as a safe retry is how a local timeout policy becomes a cluster-wide incident.

This note is a design discussion of bounded retries for flaky RPCs. It does not report a production incident, a measured retry rate, or a library benchmark. The examples are illustrative. The useful contract is the set of bounds: which failures may be retried, how many attempts are allowed, how much time remains, and whether the operation can tolerate duplication.

## Retry only what the contract allows

Not every RPC error is transient. A malformed request, an authorization failure, and a missing resource will usually fail the same way on the next attempt. Retrying those responses wastes time and hides a caller bug. A retry policy should start from a classification of outcomes, not from a loop around the client.

A practical split looks like this:

| Outcome | Typical meaning | Retry? |
|---|---|---|
| Transport timeout or connection reset | The result is unknown | Only if the operation is safe to repeat |
| Explicit unavailable or overloaded | The server refused or shed work | Yes, with backoff and a remaining deadline |
| Invalid argument or permission denied | The request itself is wrong | No |
| Success | The effect is known | No |
| Deadline exceeded at the caller | The useful waiting time is gone | No further attempts |

The unknown outcome is the important row. If the server may have completed the work, a retry is a new request with the same business meaning. That is acceptable for a read of immutable data. It is not automatically acceptable for a write. The retry policy cannot invent that safety after the fact; the RPC contract has to state it.

Idempotent methods make this easier. If repeating the same request with the same identity produces the same stored result, the caller can retry without creating a second effect. An idempotency key is useful only when the server records the key and the effect in a consistency boundary that survives the retry. Writing the key after the effect still leaves a window in which a timeout can cause duplication.

## Bound attempts, time, and amplification

A retry loop without a bound is an amplifier. If every caller retries three times immediately, a brief blip can become three times the original load. If every layer in a call chain retries independently, the amplification multiplies. A gateway that retries a backend, which retries a cache, which retries a store, can turn one user request into a burst the original timeout never described.

Three bounds belong together.

The attempt bound is the maximum number of tries for one logical operation, including the first call. Two or three attempts are often enough for a short transport failure. A larger number rarely helps a dependency that is down, and it extends the time the caller holds resources.

The time bound is the remaining deadline of the original operation. Each attempt consumes part of that budget. Sleeping before the next try also consumes it. A retry that starts after the caller has already given up is wasted work, and it can still create a side effect the user will never see.

The amplification bound is the extra load the policy is allowed to create. Immediate retries from many clients synchronize on the same failure. Exponential backoff spreads later attempts. Jitter prevents a fleet of callers from waking together. A retry budget at the client or proxy can also cap the fraction of traffic that is retry traffic, so a failing dependency is not asked to absorb a second wave of the original load.

```go
func callWithBudget(ctx context.Context, attempts int, fn func(context.Context) error) error {
	var last error
	for i := 0; i < attempts; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		last = fn(ctx)
		if last == nil || !retryable(last) {
			return last
		}
		if i == attempts-1 {
			break
		}
		if err := sleepBackoff(ctx, i); err != nil {
			return err
		}
	}
	return last
}
```

The sketch is incomplete on purpose. `retryable` must encode the outcome table. `sleepBackoff` must honor the same context. The attempt count must include the first call. None of those details belong in a hidden default that every RPC inherits.

## Deadlines travel with the call

A retry policy that grants each attempt a fresh timeout will outlive the caller. If the user-facing request has 300 milliseconds left, a downstream call that starts a new 300 millisecond timer on every retry can run far longer than the original budget. The extra attempts then occupy connections, goroutines, and server work after the useful result can no longer be returned.

Pass the remaining deadline with the RPC. Each attempt, including the first, should observe that deadline. Backoff sleeps should also observe it. When the deadline expires, the policy stops. It does not start one more try "because the last error looked transient."

Cancellation is the same rule with a different trigger. If the caller abandons the request, outstanding attempts should stop. A retry loop that ignores cancellation continues to generate load for a result nobody will read. The [admission lab](/articles/go-bounded-concurrency) makes a related point about work that has already been accepted: cancellation is cooperative, and a timeout does not undo a side effect that already happened.

Hedged requests are a related pattern with a different cost. Sending a second attempt before the first has failed can reduce tail latency for read-only work. It also creates duplicate in-flight calls by design. Hedging needs the same idempotency and deadline rules, plus a cancellation path for the slower attempt. It is not a substitute for a retry bound.

## Observe retries as load

A successful retry can hide the original failure. Average latency may look acceptable while a large fraction of requests needed a second attempt. If the dashboard records only final success, the dependency can be degrading until the retry budget is exhausted and the error rate jumps.

Count attempts separately from logical operations. Record retryable failures, exhausted budgets, and deadline stops as distinct outcomes. A rising retry rate is a signal about the dependency, not a sign that the client is healthy. Pair those counts with the remaining deadline distribution: retries that start with almost no time left are usually wasted.

Logs should carry a stable operation identity so a timeout and a later success can be recognized as one logical call. Avoid putting secrets or full request bodies into that identity. Traces help, but a sampled trace is not a complete retry ledger.

## Test the bounds, not a convenient sleep

A retry test that waits a fixed delay and hopes the second attempt ran is testing the clock. Prefer a fake transport that returns a classified error, then a success, and assert the attempt count. A second case should expire the context during backoff and assert that no further call is made. A third case should return a non-retryable error and assert that the loop stops immediately.

For writes, the test should also cover the unknown outcome: the fake server applies the effect and then drops the response. The caller retries with the same idempotency key. The stored state should show one effect, not two. That test is about the contract, not about the sleep duration.

This draft does not include a companion lab or a measured failure injection. Those would be the next artifacts if the note were published: a small RPC fake, a bounded retry helper, and tests that prove the attempt, deadline, and duplication rules.

## The tradeoff: recovery versus extra load

Bounded retries recover some transient failures and make the remaining failures visible. They also add latency on the slow path and extra work on the dependency. Immediate unbounded retries can make a short outage worse. A policy that never retries can surface errors that a single extra attempt would have absorbed.

The useful default is conservative. Retry only classified transient or unknown outcomes. Keep the attempt count small. Spend only the remaining deadline. Require an idempotency story for writes. Spread retries with backoff and jitter. Stop when the caller is gone. Those bounds do not make a flaky RPC reliable. They keep the recovery attempt from becoming a second source of failure.

## References

- [Go context](https://pkg.go.dev/context), for deadline and cancellation propagation across RPC attempts.
- [gRPC retry design](https://github.com/grpc/proposal/blob/master/A6-client-retries.md), for attempt limits, backoff, and retryable status codes.
- [Microservice boundaries](/articles/art-of-microservices), for deadlines, duplicate requests, and partial failure across a network.
- [Bounded concurrency in Go](/articles/go-bounded-concurrency), for admission, cancellation, and the observation that a timeout does not undo a completed side effect.
