defmodule DragnCardsGame.RuleBenchTest do
  @moduledoc """
  Times card moves in a 4-player LotR game as the number of automation rules
  listening to every card ("/cardById/*/inPlay") grows: card rules on every
  card in the game (most of them in decks), and game rules. Excluded by
  default:

      mix test test/bench/rule_bench_test.exs --include bench

  Set BENCH_PROFILE_OUT=<file> to also write an :eprof profile of a deck move
  with about 1000 card rules.
  """
  use ExUnit.Case, async: false
  alias DragnCardsGame.{Evaluate, AutomationRules, PluginGameHelper}

  @moduletag :bench
  @moduletag timeout: :infinity

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(DragnCards.Repo, ownership_timeout: :infinity)
    Ecto.Adapters.SQL.Sandbox.mode(DragnCards.Repo, {:shared, self()})
    :ok
  end

  @condition ["AND", ["EQUAL", "$TARGET.controller", "player1"], ["EQUAL", "$TARGET.sides.A.type", "Ally"]]

  # k "whileInPlay" rules on every card in the game.
  defp add_card_rules(game, k) do
    Enum.reduce(game["cardById"], game, fn {_id, card}, acc ->
      rules =
        for i <- 1..k, into: %{} do
          {"aura#{i}",
           %{"type" => "whileInPlay", "listenTo" => ["/cardById/*/inPlay"], "condition" => @condition,
             "onDo" => ["LOG", "on"], "offDo" => ["LOG", "off"]}}
        end

      game_def = %{"automation" => %{"cards" => %{card["databaseId"] => %{"rules" => rules}}}}
      AutomationRules.implement_card_rules(acc, game_def, card)
    end)
  end

  defp add_game_rules(game, n) do
    Enum.reduce(1..n//1, game, fn i, acc ->
      rule = %{
        "type" => "passive", "id" => "bench#{i}", "listenTo" => ["/cardById/*/inPlay"],
        "condition" => @condition ++ [["EQUAL", "$TARGET.inPlay", true]],
        "onDo" => ["LOG", "on"], "offDo" => ["LOG", "off"]
      }

      AutomationRules.add_rule_to_game(acc, rule, "bench#{i}")
    end)
  end

  defp time(f, runs) do
    f.()
    {us, _} = :timer.tc(fn -> for _ <- 1..runs, do: f.() end)
    Float.round(us / runs / 1000, 2)
  end

  @card_into_play ["MOVE_CARD", "$GAME.groupById.player1Deck.parentCardIds.[0]", "player1Play1", -1]
  @move_deck ["MOVE_STACKS", "player1Deck", "player1Discard", -1, "top"]

  defp report(label, game) do
    play = time(fn -> Evaluate.evaluate(game, @card_into_play) end, 5)
    deck = time(fn -> Evaluate.evaluate(game, @move_deck) end, 2)
    IO.puts("#{label}: card into play #{play} ms, move whole deck #{deck} ms")
  end

  test "rule dispatch timing" do
    {json, tsv} = PluginGameHelper.lotr_paths() || raise "LotR plugin not found"
    %{game: game} = PluginGameHelper.setup_game(json, tsv)
    game = Evaluate.evaluate(game, [["SET", "/numPlayers", 4], ["LOAD_CARDS", "Q01.1"]])

    game =
      [{"player1", "coreLeadership"}, {"player2", "coreLore"}, {"player3", "coreSpirit"}, {"player4", "coreTactics"}]
      |> Enum.reduce(game, fn {p, deck}, acc -> Evaluate.evaluate(acc, [["DEFINE", "$PLAYER_N", p], ["LOAD_CARDS", deck]]) end)

    base_rules = map_size(game["ruleById"])
    IO.puts("\n#{map_size(game["cardById"])} cards, #{base_rules} plugin rules")

    if out = System.get_env("BENCH_PROFILE_OUT") do
      g = add_card_rules(game, 6)
      Mix.ensure_application!(:tools)
      :eprof.start()
      :eprof.start_profiling([self()])
      Evaluate.evaluate(g, @move_deck)
      :eprof.stop_profiling()
      :eprof.log(String.to_charlist(out))
      :eprof.analyze(:total, sort: :time)
      :eprof.stop()
    end

    report("no extra rules", game)

    for k <- [1, 3, 6] do
      g = add_card_rules(game, k)
      report("#{map_size(g["ruleById"]) - base_rules} card whileInPlay rules", g)
    end

    for n <- [100, 400, 1000], do: report("#{n} game rules", add_game_rules(game, n))
  end
end
