---
title: "Bounded Retries for Flaky RPCs: Budgets, Jitter, and Idempotency"
date: "2026-12-22"
updatedAt: "2026-12-22"
category: "Systems"
excerpt: "A retry is a second attempt at an uncertain outcome. Bound the attempts, share one deadline, and retry only operations whose duplicates the server can absorb."
lang: "en"
tags: ["retries", "RPC", "timeouts", "idempotency", "backoff"]
featured: false
draft: true
---

## A timeout is not a failed call

An RPC client sends a request and waits. The wait expires. The caller now knows that no successful response arrived in time. The caller does not know whether the server never received the request, received it and is still working, or completed the work and lost the reply. Those three histories look identical at the client. Treating the timeout as a definite failure, then immediately issuing the same call again, can duplicate a side effect that already happened.

This is the first constraint on retries. Retrying is useful when the failure is likely transient and the operation can be repeated safely. Retrying is harmful when the first attempt may still be in flight, when the server is already overloaded, or when a second execution would charge a card, enqueue a job, or increment a counter twice. A retry policy that ignores those cases is not resilience. It is an amplifier.

The rest of this note is a design checklist for a bounded retry loop. It does not describe a production service operated by the author, and it does not claim measured availability gains. The companion [admission-control note](/articles/go-bounded-concurrency) covers a related bound: how many operations may enter a process at once. Retries sit on the other side of that boundary, in the caller that must decide whether to try again.

## Name the budget before choosing a backoff formula

A useful retry policy starts with quantities, not with a library default. How many attempts may this call make, including the first? How long may the whole sequence last? Which errors are retryable? What identity will the server use to recognize a duplicate? If those answers are missing, exponential backoff only spaces out an unbounded or unsafe loop.

The attempt cap and the deadline answer different questions. An attempt cap stops a client from hammering a dependency that returns a fast error. A deadline stops a client from waiting through slow failures that still fit inside the attempt cap. Both are required. Three attempts against a dependency that takes nine seconds to time out can consume twenty-seven seconds even when the original caller only had two seconds of remaining budget.

Pass the remaining deadline with the call. Each attempt should use a timeout no larger than the time still available. Sleeps between attempts also consume that budget. A backoff that would wake after the deadline should not start; the client should fail with the last observed error, or with a deadline error if that is the more accurate description.

```text
deadline remaining: 800ms
attempt 1 timeout:  min(per-attempt timeout, remaining)
sleep:              min(backoff, remaining after attempt 1)
attempt 2 timeout:  min(per-attempt timeout, remaining)
stop:               remaining is too small for another useful attempt
```

Hedged requests are a different tool. Sending a second copy while the first is still outstanding can reduce tail latency for read-only work. They still consume capacity and still need a cancellation path for the loser. They are not a substitute for a retry after a completed failure, and they are unsafe for non-idempotent writes.

## Retry only errors that can change on a later attempt

Not every RPC error is flaky. A validation failure, an authorization denial, and a missing resource will usually repeat. Retrying them wastes budget and hides a caller bug. Transient conditions are narrower: connection resets before a response, selected unavailable or resource-exhausted statuses, and timeouts where the operation is known to be safe to repeat.

Classify errors at the client, and keep the classification conservative. If the status is unknown, prefer failing closed unless the operation is explicitly idempotent and the deadline still allows another attempt. Record the classification in logs so a retry storm can be distinguished from a genuine outage.

Cancellation is not a retryable failure. If the caller context is done, the loop should stop even when the last attempt failed with a retryable status. Continuing after cancellation spends work the original request no longer wants, and it can outlive the request that owned the deadline.

## Backoff without jitter still synchronizes clients

Immediate retries convert a brief blip into a thundering herd. A fixed delay is better, but many clients that failed together will still retry together. Exponential backoff spreads later attempts, and jitter spreads clients that share the same failure time. Full jitter, which samples a delay uniformly from zero up to the current backoff cap, is a simple default. The exact formula matters less than the presence of a cap, a maximum delay, and randomness.

Backoff also needs a floor when the dependency returns a retry-after hint. Honor a server-provided delay when it fits inside the remaining budget. Ignore it when it would exceed the deadline; waiting past the caller's useful lifetime is not recovery.

A retry loop that lives in every hop of a call chain multiplies. If a gateway retries three times and each backend retries three times, one user request can become nine backend attempts. Prefer retries at one layer, usually the layer that owns the idempotency key and the deadline. Downstream services should fail fast enough for that owner to decide.

## Idempotency is a server contract, not a client hope

A client can attach an idempotency key to every attempt of the same logical operation. That key is useful only if the server stores the key and the effect in a consistency boundary that survives crashes. Writing the key after the side effect leaves a window where a retry can apply the effect again. Writing the key before the effect leaves a window where a crash can record success for work that never happened. The protocol has to say which window is acceptable and how recovery closes it.

Read-only RPCs are the easy case, provided the read is allowed to observe a later state. Conditional writes can be made retry-safe with a compare-and-set or a unique constraint. Unconditional increments, appends, and "send this message" operations need an explicit duplicate policy. If that policy does not exist, the correct client behavior is one attempt and a surfaced uncertainty, not a hopeful second call.

The same key must be reused across attempts of one logical operation and must not be reused for a later, distinct operation. Generating a new key on every retry defeats the server's duplicate check. Generating one key for an entire user session conflates unrelated work.

## Observe retries as load, not as recovered errors

A successful retry can hide a dependency that is failing half the time. Count attempts, not only final outcomes. Track retryable errors, exhausted budgets, deadline expirations, and duplicate detections at the server. A dashboard that shows only the final success rate will look healthy while the dependency is absorbing several times the useful request rate.

When retries begin to dominate, the next control is often admission or load shedding, not a larger attempt cap. Adding attempts during overload increases the offered load that caused the failures. Bounded retries keep a local incident from becoming a self-inflicted retry storm.

## A minimal loop

The following sketch is teaching code. It omits transport details and assumes `retryable` and `sleep` are defined by the surrounding client.

```go
func callWithRetry(ctx context.Context, attempts int, op func(context.Context) error) error {
    var last error
    for i := 0; i < attempts; i++ {
        if err := ctx.Err(); err != nil {
            return err
        }
        last = op(ctx)
        if last == nil || !retryable(last) || i == attempts-1 {
            return last
        }
        if err := sleep(ctx, backoff(i)); err != nil {
            return err
        }
    }
    return last
}
```

The loop is bounded by `attempts`, stops on cancellation, and refuses to retry unclassified errors. It still needs a deadline on `ctx`, a jittered `backoff`, and an operation that is safe to repeat. Without those, the code is only a shorter way to make the same unsafe call several times.

## References

- [Go context](https://pkg.go.dev/context), for cancellation and deadline propagation across attempts.
- [gRPC retry design](https://github.com/grpc/grpc/blob/master/doc/retry.md), for status classification and hedging versus retrying.
- [Admission control in Go](/articles/go-bounded-concurrency), for bounding work that retries would otherwise multiply.
- [Microservice failure boundaries](/articles/art-of-microservices), for deadlines and idempotency across service calls.
