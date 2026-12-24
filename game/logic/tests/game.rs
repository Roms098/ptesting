//! Runs without a network: `builda logic test`.
use cysj_logic_sdk::testworld::TestWorld;
use cysj_logic_sdk::Game;
use game_logic::{Bought, Card, DuelPaid, GameLogic, Paid, Save, State};
use serde_json::json;

type World = TestWorld<GameLogic>;
const MATCH_MS: u64 = 60_000;
const DAY_MS: u64 = 86_400_000;

fn rich(w: &mut World, candy: i64) -> cysj_logic_sdk::ActorRef {
    let p = w.player("p1");
    w.call::<State>(&p, "load", json!(null)).unwrap();
    let mut s: Save = w.key(&p, "save").unwrap();
    s.candy = candy;
    w.set_key(&p, "save", s);
    p
}
fn load(w: &mut World, p: &cysj_logic_sdk::ActorRef) -> State {
    w.call(p, "load", json!(null)).unwrap()
}
fn refused<T: std::fmt::Debug, E: std::fmt::Debug>(r: Result<T, E>, code: &str) {
    let e = format!("{:?}", r.unwrap_err());
    assert!(e.contains(code), "{e} is not {code}");
}

#[test]
fn manifest_is_valid() {
    GameLogic::describe().validate(false).unwrap();
}

#[test]
fn a_new_player_gets_the_starting_set() {
    let mut w = World::new();
    let p = w.player("p1");
    let s = load(&mut w, &p);
    assert_eq!((s.candy, s.won, s.team.len(), s.lv.len()), (60, 0, 8, 9));
    assert!(s.lv.values().all(|&l| l == 1) && s.run.is_empty());
}

#[test]
fn level_up_pays_once_and_checks_the_purse() {
    let mut w = World::new();
    let p = rich(&mut w, 100);
    for _ in 0..2 {
        let s: State = w.call(&p, "level_up", json!({"k": "sock", "to": 2})).unwrap();
        assert_eq!((s.candy, s.lv["sock"]), (40, 2));
    }
    refused(w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 3})), "too_poor");
    refused(w.call::<State>(&p, "level_up", json!({"k": "sock", "to": 9})), "bad_level");
    refused(w.call::<State>(&p, "level_up", json!({"k": "ted", "to": 2})), "not_owned");
}

#[test]
fn a_team_is_eight_different_creatures_you_own() {
    let mut w = World::new();
    let p = w.player("p1");
    let ok = ["jack", "sock", "crumb", "brolly", "peeper", "prickle", "waxy", "molar"];
    let s: State = w.call(&p, "set_team", json!(ok)).unwrap();
    assert_eq!(s.team, ok);
    let (mut twice, mut stranger) = (ok, ok);
    twice[0] = "sock";
    stranger[0] = "ted";
    refused(w.call::<State>(&p, "set_team", json!(twice)), "bad_team");
    refused(w.call::<State>(&p, "set_team", json!(stranger)), "bad_team");
    refused(w.call::<State>(&p, "set_team", json!(ok[1..])), "bad_team");
    assert_eq!(load(&mut w, &p).team, ok);
}

#[test]
fn repeating_a_pack_request_shows_the_same_cards_for_one_price() {
    let mut w = World::new();
    let p = rich(&mut w, 240);
    let a: Bought = w.call(&p, "buy_pack", json!({"pack": 1, "id": "request-1"})).unwrap();
    let b: Bought = w.call(&p, "buy_pack", json!({"pack": 1, "id": "request-1"})).unwrap();
    assert_eq!((a.got.len(), a.me.candy), (3, 0));
    assert_eq!((&a.got, a.me.lv), (&b.got, b.me.lv));
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 0, "id": "request-2"})), "too_poor");
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 9, "id": "request-2"})), "unknown_row");
    refused(w.call::<Bought>(&p, "buy_pack", json!({"pack": 0, "id": "a:b,c:d:e"})), "bad_id");
}

#[test]
fn packs_follow_the_printed_odds_and_a_full_save_still_loads() {
    let mut w = World::new();
    let p = rich(&mut w, 10_000_000);
    let (mut rare, mut common, n) = (0, 0, 1500);
    for i in 0..n {
        let b: Bought = w.call(&p, "buy_pack", json!({"pack": 2, "id": format!("request-{i}")})).unwrap();
        let is = |c: &Card, l: &[&str]| l.contains(&c.k.as_str());
        assert!(is(&b.got[3], &["hoover", "needle", "chill", "plug", "snip", "nell", "manor", "cuckoo", "toast", "bin", "tub", "ted", "bed", "piano", "tv", "hat", "snow", "washer", "grub", "rider", "tome", "sheep", "closet"]), "last card {:?}", b.got[3]);
        rare += b.got[..3].iter().filter(|c| is(c, &["tub", "ted", "bed", "piano", "washer", "sheep", "closet"])).count();
        common += b.got[..3].iter().filter(|c| is(c, &["ticktock", "sock", "crumb", "brolly", "molar", "moth", "knit", "web", "rat", "sprout", "dust", "fish"])).count();
    }
    let pct = |c: usize| c as f64 * 100.0 / (n * 3) as f64;
    assert!((pct(rare) - 7.0).abs() < 1.5 && (pct(common) - 40.0).abs() < 3.0, "{} {}", pct(rare), pct(common));
    let s = load(&mut w, &p);
    assert!(s.lv.len() == 49 && s.lv.values().all(|&l| l == 10));
    assert!(w.warnings().is_empty(), "{:?}", w.warnings());
}

#[test]
fn a_match_pays_once_and_unlocks_the_next_rival() {
    let mut w = World::new();
    let p = w.player("p1");
    refused(w.call::<String>(&p, "start_match", 1i64), "rival_locked");
    for (foe, gain, gift) in [(0i64, 70, None), (1, 90, Some("hoover"))] {
        let id: String = w.call(&p, "start_match", foe).unwrap();
        refused(w.call::<Paid>(&p, "finish_match", json!({"id": id, "win": true})), "too_soon");
        w.advance_ms(MATCH_MS);
        let before = load(&mut w, &p).candy;
        for _ in 0..2 {
            let r: Paid = w.call(&p, "finish_match", json!({"id": id, "win": true})).unwrap();
            assert_eq!((r.gain, r.first, r.gift.as_deref()), (gain, true, gift));
            assert_eq!((r.me.candy, r.me.won), (before + gain, foe + 1));
        }
    }
}

#[test]
fn rematches_and_losses_pay_less_and_an_old_match_pays_nothing() {
    let mut w = World::new();
    let p = w.player("p1");
    let mut play = |foe: i64, win: bool| {
        let id: String = w.call(&p, "start_match", foe).unwrap();
        w.advance_ms(MATCH_MS);
        w.call::<Paid>(&p, "finish_match", json!({"id": id, "win": win})).unwrap()
    };
    let r = play(0, false);
    assert_eq!((r.gain, r.first, r.me.won), (15, false, 0));
    play(0, true);
    let r = play(0, true);
    assert_eq!((r.gain, r.first, r.me.won), (35, false, 1));
    let old: String = w.call(&p, "start_match", 1i64).unwrap();
    let _: String = w.call(&p, "start_match", 1i64).unwrap();
    w.advance_ms(MATCH_MS);
    refused(w.call::<Paid>(&p, "finish_match", json!({"id": old, "win": true})), "unknown_match");
}

#[test]
fn a_gift_you_already_own_becomes_candy() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let mut s: Save = w.key(&p, "save").unwrap();
    s.won = 1;
    s.lv.insert("hoover".into(), 3);
    w.set_key(&p, "save", s);
    let id: String = w.call(&p, "start_match", 1i64).unwrap();
    w.advance_ms(MATCH_MS);
    let r: Paid = w.call(&p, "finish_match", json!({"id": id, "win": true})).unwrap();
    assert_eq!((r.gain, r.gift, r.me.lv["hoover"]), (190, None, 3));
}

#[test]
fn only_the_battle_server_pays_an_online_battle_and_only_ten_a_day() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    refused(w.call::<DuelPaid>(&p, "duel_done", json!({"match": "m0", "win": true})), "forbidden_caller");
    for _ in 0..2 {
        assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m0", "win": true})).unwrap().gain, 50);
    }
    assert_eq!(load(&mut w, &p).candy, 50);
    for i in 1..10 {
        let m = format!("m{i}");
        assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": m, "win": false})).unwrap().gain, 10);
    }
    assert_eq!(w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m10", "win": true})).unwrap().gain, 0);
    assert_eq!(load(&mut w, &p).candy, 140);
}

#[test]
fn battles_count_for_missions_and_the_ranking() {
    let mut w = World::new();
    let p = rich(&mut w, 0);
    let q = w.player("p2");
    w.call::<State>(&q, "load", json!(null)).unwrap();
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 2, "id": "claim-0001"})), "not_done");
    w.call_as_room::<DuelPaid>("r", &p, "duel_done", json!({"match": "m0", "win": true})).unwrap();
    w.call_as_room::<DuelPaid>("r", &q, "duel_done", json!({"match": "m0", "win": false})).unwrap();
    w.run_until_idle();
    let s = load(&mut w, &p);
    assert_eq!((s.points, s.q.fights, s.q.wins, s.q.duels, s.q.total), (30, 1, 1, 1, 1));
    // Three cards, once, and a repeated request shows the same three.
    let a: Bought = w.call(&p, "claim", json!({"mission": 2, "id": "claim-0002"})).unwrap();
    let b: Bought = w.call(&p, "claim", json!({"mission": 2, "id": "claim-0002"})).unwrap();
    assert_eq!((a.got.len(), &a.got), (3, &b.got));
    refused(w.call::<Bought>(&p, "claim", json!({"mission": 2, "id": "claim-0003"})), "claimed");
    w.call::<()>(&q, "board", json!(null)).unwrap();
    w.run_until_idle();
    let e = format!("{:?}", w.events("p2"));
    assert!(e.contains("p1") && e.contains("30") && e.contains("rank"), "{e}");
    // Next day the daily missions start over; points stay.
    w.advance_ms(DAY_MS);
    let s = load(&mut w, &p);
    assert_eq!((s.points, s.q.wins, s.q.total, s.q.got.len()), (30, 0, 1, 0));
}
