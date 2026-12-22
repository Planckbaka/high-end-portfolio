---
title: "Bounded Retries for Flaky RPCs: Budgets, Jitter, and Idempotency"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Go"
excerpt: "A retry is a second attempt at an operation whose first outcome is unknown. Bound the attempts, share one deadline, and retry only when the remote effect can tolerate a duplicate."
lang: "en"
tags: ["retries", "RPC", "timeouts", "idempotency", "backoff"]
featured: false
draft: true
---

## A timeout does not tell you whether the call happened

An RPC client sends a request, waits, and receives no response before its deadline. The server may never have received the request. It may have executed the request and lost the reply. It may still be working. Those three histories look identical from the client: the call timed out.

Retrying is therefore a second attempt at an operation whose first outcome is unknown. That is useful when the failure was transient and the operation is safe to repeat. It is harmful when the first attempt already committed a side effect, or when every caller retries at once and the downstream is already overloaded.

The useful design questions are concrete. Which errors are retryable? How many attempts may this call make? How long may the whole sequence last? What identity does a repeated request carry? Who observes that retries happened, rather than only that the final attempt succeeded or failed?

This note is a draft. It does not describe a production retry library, and it does not claim measured latency or availability numbers.

## Classify the failure before repeating the work

Not every error is a candidate for retry. A malformed request, an authorization failure, and a missing resource will usually fail again if the client simply sends the same bytes. Retrying those cases adds load and hides a bug or a contract mismatch.

Transient failures are different. A connection reset, a brief unavailability, or a deadline that expired while the server was restarting may succeed on a later attempt. Even then, the client needs a policy for unknown outcomes. If the operation is not idempotent, a timeout after the server committed the write is not a license to write again.

A small classification is enough to start:

| Observed outcome | Typical meaning | Retry? |
|---|---|---|
| Invalid argument, unauthenticated, not found | The request or caller is wrong | No |
| Unavailable, connection reset, deadline exceeded | The attempt may have been lost or delayed | Only if the operation can tolerate a duplicate |
| Resource exhausted, overloaded | The downstream is asking for less work | Only with a budget, backoff, and admission control |
| Success | The effect is known | No |

gRPC status codes and HTTP status codes are hints, not a complete policy. `UNAVAILABLE` is often retryable. `DEADLINE_EXCEEDED` is retryable only when repeating the call cannot create a second committed effect. `RESOURCE_EXHAUSTED` is a signal to slow down, not to immediately try again.

## Bound attempts, time, and concurrency together

An unbounded retry loop is a queue with no admission control. Each waiting caller holds a goroutine, a connection, and the original request. If the downstream recovers slowly, the retries arrive as a second wave of load.

Three limits belong together:

1. A maximum number of attempts, including the first call.
2. An end-to-end deadline for the whole sequence, not a fresh timeout for each attempt.
3. A cap on how many retries the process may have in flight.

The deadline is the important one. If a caller is willing to wait 800 ms, three attempts of 800 ms each can keep the user waiting for more than two seconds, plus backoff. The retry loop should spend from one budget. When the remaining time is shorter than a useful attempt, the loop should stop.

```go
func callWithRetry(ctx context.Context, maxAttempts int, call func(context.Context) error) error {
	var last error
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		last = call(ctx)
		if last == nil || !retryable(last) || attempt == maxAttempts {
			return last
		}
		if err := sleepBackoff(ctx, attempt); err != nil {
			return err
		}
	}
	return last
}
```

This sketch still needs a real backoff, a retry classifier, and a deadline on `ctx`. It is enough to show the control points: cancellation is checked before each attempt, the last error is preserved, and the loop cannot run forever.

Admission control still matters. Retries should not bypass the same concurrency limit that protects the first attempt. If a gateway already rejects excess work, a client-side retry storm can recreate the queue the gateway refused to build.

## Back off, and do not synchronize the herd

Immediate retries are appropriate only for a narrow class of failures, such as a connection that failed before the request was written. For overload and restart, the client should wait. Exponential backoff increases the wait after each failed attempt. A cap keeps the wait from growing without bound.

Without jitter, many clients that failed together will retry together. The downstream then sees a synchronized spike. Full jitter, which picks a wait uniformly between zero and the current backoff cap, spreads those attempts. The exact formula is less important than the property: retries from independent callers should not share a clock edge.

Backoff also consumes the deadline. A 200 ms wait is useful only if 200 ms remains and a later attempt can still finish. Sleeping past the caller's deadline is not recovery; it is a delayed failure.

## Make the repeated request identifiable

If a write may be retried, the server needs a way to recognize the same logical operation. An idempotency key, a client-generated request ID, or a natural unique constraint can serve that role. The key is meaningful only if the server stores the outcome with the effect, or can reconstruct that the effect already happened.

A cache entry written after the side effect still leaves a window: the process can crash between commit and cache write, and the retry will look new. The storage of the key and the business change need a consistency boundary that matches the promised guarantee.

Reads are easier, but not free. A retried read can still amplify load, and a retried read against a lagging replica can return a different snapshot. The caller should know which of those outcomes is acceptable.

Hedged requests are a related but distinct tool. Sending a second copy while the first is still in flight can reduce tail latency for idempotent reads. It also doubles load. Hedging without a budget is another way to retry too eagerly.

## Observe retries as their own signal

A success after two attempts is not the same event as a success on the first attempt. Metrics should count attempts, retryable failures, exhausted budgets, and time spent waiting between attempts. Logs should carry the request identity so a duplicate can be traced to the original call.

If dashboards show only the final status, a service can look healthy while every request is succeeding on the third try. That pattern is a warning that the first attempt is unreliable, or that the retry policy is masking overload.

Test the policy with controlled failures. A fake server that fails twice and then succeeds should produce three attempts and one success. A fake server that always times out should stop at the attempt limit or the deadline, whichever comes first. A canceled context should not start another attempt. Those checks are more informative than a live call that happened to succeed.

## References

- [Go context](https://pkg.go.dev/context), for deadlines and cancellation across a retry loop.
- [gRPC status codes](https://grpc.io/docs/guides/status-codes/), for classifying RPC outcomes.
- [Bounded concurrency in Go](/articles/go-bounded-concurrency), for admission limits that retries must not bypass.
- [Microservice boundaries](/articles/art-of-microservices), for deadlines, duplicate requests, and partial failure across a network.
