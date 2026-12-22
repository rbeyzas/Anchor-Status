//! `pick` against random candidates and random policies (SOW D3): whatever
//! the policy, it never returns an anchor for which `is_safe` (with the
//! policy's two minimums) is false, and whenever a candidate passes the
//! policy it returns the highest-scoring one, the first on a tie.
//!
//! The candidates come from the stand-in contracts in test.rs, so a case
//! can hold states the real contracts would not reach (a withheld card with
//! a high score, a window over a deactivated anchor); the guard must hold
//! for those too. The run fails if the cases did not exercise every reason
//! and both outcomes of `pick`, so it cannot pass by testing nothing.

extern crate std;

use crate::test::{active, card, mocks_in, window, Mocks, DAY, NOW};
use crate::{oracle, registry, GuardError, Policy, GATE_FLAGS, MAX_CANDIDATES};
use proptest::prelude::*;
use proptest::test_runner::{Config, TestRunner};
use soroban_sdk::{testutils::EnvTestConfig, Env, String, Symbol, Vec};
use std::cell::RefCell;

const CASES: u32 = 10_000;

/// PROPTEST_CASES overrides the count for a quick run; the SOW's figure is
/// the default.
fn cases() -> u32 {
    std::env::var("PROPTEST_CASES").ok().and_then(|v| v.parse().ok()).unwrap_or(CASES)
}

#[derive(Clone, Debug)]
struct Candidate {
    registered: bool,
    deactivated: bool,
    /// 0 none, 1 in force, 2 starts in 30 minutes, 3 starts in 2 hours,
    /// 4 cancelled while in force, 5 ended.
    window: u8,
    has_card: bool,
    withheld: bool,
    score: u32,
    confidence: u32,
    flags: u32,
    age: u64,
}

/// Each of the flags that matter, set now and then.
fn flags() -> impl Strategy<Value = u32> {
    prop::collection::vec(prop::bool::weighted(0.04), 10).prop_map(|bits| {
        [0, 1, 2, 3, 4, 5, 8, 9, 16, 17]
            .iter()
            .zip(bits)
            .fold(0u32, |mask, (bit, on)| if on { mask | 1 << bit } else { mask })
    })
}

fn candidate() -> impl Strategy<Value = Candidate> {
    (
        prop::bool::weighted(0.93),
        prop::bool::weighted(0.08),
        prop::sample::select(std::vec![0u8, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5]),
        prop::bool::weighted(0.92),
        prop::bool::weighted(0.08),
        0..=100u32,
        0..=100u32,
        flags(),
        prop::sample::select(std::vec![0u64, 3_600, 3_600, 3_600, 3_600, 3_600, DAY, DAY + 1, 3 * DAY]),
    )
        .prop_map(|(registered, deactivated, window, has_card, withheld, score, confidence, flags, age)| Candidate {
            registered,
            deactivated,
            window,
            has_card,
            withheld,
            score,
            confidence,
            flags,
            age,
        })
}

fn policy() -> impl Strategy<Value = Policy> {
    (
        0..=80u32,
        0..=80u32,
        prop::sample::select(std::vec![GATE_FLAGS, GATE_FLAGS, 0, GATE_FLAGS | 1 << 16 | 1 << 17, 1 << 8]),
        prop::sample::select(std::vec![DAY, DAY, 0, 2 * DAY]),
        prop::sample::select(std::vec![0u64, 0, 3_600]),
    )
        .prop_map(|(min_score, min_confidence, blocked_flags, max_card_age, maintenance_margin)| Policy {
            min_score,
            min_confidence,
            blocked_flags,
            max_card_age,
            maintenance_margin,
        })
}

fn set_up(m: &Mocks, id: &Symbol, c: &Candidate) {
    let env = &m.env;
    let status = c.registered.then(|| {
        let mut s = active(env);
        if c.deactivated {
            s.state = registry::AnchorState::Deactivated;
            s.reason = String::from_str(env, "x");
        }
        s
    });
    m.registry.set_status(id, &status);
    let w = match c.window {
        1 => Some(window(env, NOW - 600, NOW + 3_600, false)),
        2 => Some(window(env, NOW + 1_800, NOW + 7_200, false)),
        3 => Some(window(env, NOW + 7_200, NOW + 9_000, false)),
        4 => Some(window(env, NOW - 600, NOW + 3_600, true)),
        5 => Some(window(env, NOW - 7_200, NOW - 1, false)),
        _ => None,
    };
    m.registry.set_maintenance(id, &w);
    let verdict = oracle::Verdict {
        score: c.score,
        confidence: c.has_card.then_some(c.confidence),
        flags: c.flags,
        withheld: c.withheld,
        card_score: c.has_card.then_some(c.score),
    };
    let stored = c.has_card.then(|| card(env, c.score, c.confidence, c.flags, NOW - c.age));
    m.oracle.set(id, &verdict, &stored);
}

#[derive(Default)]
struct Seen {
    picked: u32,
    none: u32,
    reasons: [u32; 8],
    passed: u32,
}

#[test]
fn pick_never_returns_an_unsafe_anchor_and_misses_no_safe_one() {
    let seen = RefCell::new(Seen::default());
    let cases = cases();
    let mut runner = TestRunner::new(Config { cases, failure_persistence: None, ..Config::default() });
    let strategy = (prop::collection::vec(candidate(), 0..=MAX_CANDIDATES as usize), policy());
    runner
        .run(&strategy, |(candidates, policy)| {
            // Thousands of Envs: no snapshot file each, and no budget cap
            // (the guard's cost is measured in tests/importable.rs).
            let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false });
            env.cost_estimate().budget().reset_unlimited();
            let m = mocks_in(env);
            let env = &m.env;
            let mut ids = Vec::new(env);
            for (i, c) in candidates.iter().enumerate() {
                let id = Symbol::new(env, &std::format!("c{i}"));
                set_up(&m, &id, c);
                ids.push_back(id);
            }

            // The reason for each candidate under the caller's policy, and
            // the answer `pick` must give: the best score among those that
            // pass, the first listed on a tie.
            let mut expected: Option<(Symbol, u32)> = None;
            for (id, c) in ids.iter().zip(candidates.iter()) {
                match m.guard.try_check(&id, &policy) {
                    Ok(Ok(())) => {
                        seen.borrow_mut().passed += 1;
                        if expected.as_ref().map_or(true, |(_, top)| c.score > *top) {
                            expected = Some((id.clone(), c.score));
                        }
                    }
                    Err(Ok(reason)) => seen.borrow_mut().reasons[reason as usize - 1] += 1,
                    other => panic!("check did not answer: {other:?}"),
                }
            }
            let picked = m.guard.pick(&ids, &policy);
            prop_assert_eq!(picked.clone(), expected.map(|(id, _)| id));
            if let Some(id) = &picked {
                prop_assert!(m.guard.try_check(id, &policy) == Ok(Ok(())));
                // The SOW's sentence, for any policy: a policy only adds to
                // what is_safe requires.
                prop_assert!(
                    m.guard.is_safe(id, &policy.min_score, &policy.min_confidence),
                    "pick chose {:?} under {:?}, which is_safe rejects",
                    id,
                    policy
                );
                seen.borrow_mut().picked += 1;
            } else {
                seen.borrow_mut().none += 1;
            }

            // And with `is_safe`'s own policy.
            let (s, c) = (policy.min_score, policy.min_confidence);
            let plain = m.guard.default_policy(&s, &c);
            if let Some(id) = m.guard.pick(&ids, &plain) {
                prop_assert!(m.guard.is_safe(&id, &s, &c), "pick chose {:?}, which is_safe rejects", id);
            }
            for id in ids.iter() {
                prop_assert_eq!(m.guard.is_safe(&id, &s, &c), m.guard.try_check(&id, &plain) == Ok(Ok(())));
            }
            Ok(())
        })
        .unwrap();

    let seen = seen.into_inner();
    let tested = seen.picked + seen.none;
    assert_eq!(tested, cases);
    assert!(seen.picked > cases / 5 && seen.none > cases / 10, "picked {} of {tested}", seen.picked);
    assert!(seen.passed > 0);
    for reason in [
        GuardError::Unknown,
        GuardError::Inactive,
        GuardError::Maintenance,
        GuardError::Withheld,
        GuardError::GateFlag,
        GuardError::BelowConfidence,
        GuardError::BelowScore,
    ] {
        let n = seen.reasons[reason as usize - 1];
        assert!(n > cases / 50, "{reason:?} came up only {n} times");
    }
}
