defmodule DragnCardsGame.AutomationRulesDispatchTest do
  @moduledoc """
  Rule dispatch binds $THIS/$TARGET with Evaluate.bind_vars and skips card
  rules gated on "$THIS.inPlay" while their card is out of play. Both must
  give exactly what the original implementation (kept below as a reference)
  gives: same game, same variables left behind, same errors.
  """
  use ExUnit.Case, async: true
  alias DragnCardsGame.{Evaluate, AutomationRules, RuleMap}

  defp card(id, extra) do
    Map.merge(
      %{
        "id" => id,
        "currentSide" => "A",
        "sides" => %{"A" => %{"name" => "Card #{id}", "type" => "Ally"}, "B" => %{"name" => "Back", "type" => "Back"}},
        "controller" => "player1",
        "inPlay" => false,
        "tokens" => %{"damage" => 0},
        "ruleIds" => []
      },
      extra
    )
  end

  defp base_game(cards) do
    %{
      "roomSlug" => "room",
      "pluginId" => 1,
      "groupById" => %{},
      "currentScopeIndex" => 0,
      "variables" => %{},
      "functions" => %{},
      "messages" => [],
      "ruleById" => %{},
      "ruleMap" => %{},
      "automationEnabled" => true,
      "playerUi" => %{"playerN" => "player1"},
      "playerData" => %{"player1" => %{"threat" => 25}},
      "cardById" => Map.new(cards, &{&1["id"], &1})
    }
  end

  defp add_card_rules(game, card_id, rules) do
    game_def = %{"automation" => %{"cards" => %{"db" <> card_id => %{"rules" => rules}}}}
    card = Map.put(game["cardById"][card_id], "databaseId", "db" <> card_id)
    game = put_in(game, ["cardById", card_id], card)
    AutomationRules.implement_card_rules(game, game_def, card)
  end

  # The rule dispatch as it was before bind_vars and the in-play check.
  defp reference_apply(game, game_old, update_paths, target_path, trace) do
    if is_map(game["ruleMap"]) and game["automationEnabled"] == true do
      update_paths
      |> RuleMap.get_ids_by_paths(game["ruleMap"])
      |> Enum.map(fn id -> get_in(game["ruleById"], [id]) end)
      |> Enum.sort_by(&(&1["priority"] || :infinity))
      |> Enum.reduce(game, fn rule, acc ->
        if rule["disabled"] == true do
          acc
        else
          reference_wrapper(rule, target_path, game_old, acc, ["apply_automation_rule_wrapper #{rule["id"]}" | trace])
        end
      end)
    else
      game
    end
  end

  defp reference_wrapper(rule, target_path, game_old, game_new, trace) do
    {game_new, game_old} =
      if rule["this_id"] do
        {game_new
         |> Evaluate.evaluate(["VAR", "$THIS_ID", rule["this_id"]], ["game_new" | trace])
         |> Evaluate.evaluate(["VAR", "$THIS", "$GAME.cardById.$THIS_ID"], ["game_new" | trace]),
         game_old
         |> Evaluate.evaluate(["VAR", "$THIS_ID", rule["this_id"]], ["game_old" | trace])
         |> Evaluate.evaluate(["VAR", "$THIS", "$GAME.cardById.$THIS_ID"], ["game_old" | trace])}
      else
        {game_new, game_old}
      end

    {game_new, game_old} =
      if is_list(target_path) and Enum.count(target_path) >= 2 do
        {game_new
         |> Evaluate.evaluate(["VAR", "$TARGET_ID", Enum.at(target_path, 1)], ["game_new" | trace])
         |> Evaluate.evaluate(["VAR", "$TARGET", "$GAME." <> Enum.at(target_path, 0) <> ".$TARGET_ID"], ["game_new" | trace]),
         game_old
         |> Evaluate.evaluate(["VAR", "$TARGET_ID", Enum.at(target_path, 1)], ["game_old" | trace])
         |> Evaluate.evaluate(["VAR", "$TARGET", "$GAME." <> Enum.at(target_path, 0) <> ".$TARGET_ID"], ["game_old" | trace])}
      else
        {game_new, game_old}
      end

    prev_prev_game = game_new["prev_game"]
    game_new = put_in(game_new["prev_game"], game_old)

    game_new =
      case rule["type"] do
        "trigger" -> AutomationRules.apply_trigger_rule(rule, game_old, game_new, ["apply_trigger_rule #{rule['id']}" | trace])
        "passive" -> AutomationRules.apply_passive_rule(rule, game_old, game_new, ["apply_passive_rule #{rule['id']}" | trace])
        _ -> game_new
      end

    put_in(game_new["prev_game"], prev_prev_game)
  end

  defp outcome(fun) do
    try do
      {:ok, normalize(fun.())}
    rescue
      e -> {:error, Exception.message(e)}
    end
  end

  # Card rules stamp the time they ran, and variables can hold copies of cards.
  defp normalize(%{} = map) when not is_struct(map) do
    map |> Map.delete("triggeredTimestamp") |> Map.new(fn {k, v} -> {k, normalize(v)} end)
  end

  defp normalize(list) when is_list(list), do: Enum.map(list, &normalize/1)
  defp normalize(other), do: other

  defp assert_same_dispatch(game_new, game_old, paths, target_path) do
    expected = outcome(fn -> reference_apply(game_new, game_old, paths, target_path, []) end)
    actual = outcome(fn -> AutomationRules.apply_automation_rules_for_update_paths(game_new, game_old, paths, target_path, []) end)
    assert actual == expected
    actual
  end

  describe "bind_vars" do
    defp var_statements(game, bindings) do
      Enum.reduce(bindings, game, fn {name, code}, acc -> Evaluate.evaluate(acc, ["VAR", name, code]) end)
    end

    defp assert_same_binding(game, bindings) do
      expected = outcome(fn -> var_statements(game, bindings) end)
      assert outcome(fn -> Evaluate.bind_vars(game, bindings) end) == expected
    end

    test "matches VAR statements across scope layouts" do
      g = base_game([card("c1", %{"inPlay" => true})])
      bindings = [{"$THIS_ID", "c1"}, {"$THIS", "$GAME.cardById.$THIS_ID"}]

      for {index, vars} <- [
            {0, %{}},
            {0, %{"1" => %{"$THIS" => "user"}}},
            {1, %{"1" => %{"$X" => 1}}},
            {1, %{"1" => %{}, "2" => %{"$THIS" => "stale"}, "3" => %{"$Y" => 2}}},
            {3, %{"1" => %{"$THIS_ID" => "outer"}, "2" => %{}}},
            {0, %{"2" => %{"$THIS" => "deep"}}}
          ] do
        game = g |> Map.put("currentScopeIndex", index) |> Map.put("variables", vars)
        assert_same_binding(game, bindings)
      end
    end

    test "matches VAR statements for different kinds of values" do
      game = base_game([card("c1", %{"inPlay" => true})]) |> put_in(["variables", "1"], %{"$N" => "c1"})

      for bindings <- [
            [{"$THIS_ID", "missing"}, {"$THIS", "$GAME.cardById.$THIS_ID"}],
            [{"$THIS_ID", "$N"}, {"$THIS", "$GAME.cardById.$THIS_ID"}],
            [{"$TARGET_ID", "player1"}, {"$TARGET", "$GAME.playerData.$TARGET_ID"}],
            [{"$T", "{{$N}}-x"}],
            [{"$T", ["ADD", 1, 2]}],
            [{"$T", "$GAME.cardById.c1.sides.currentFace"}],
            [{"$T", "$UNDEFINED_VAR"}],
            []
          ] do
        assert_same_binding(game, bindings)
      end
    end

    test "falls back to VAR when the game has no scope index or is not a game" do
      bindings = [{"$THIS_ID", "c1"}, {"$THIS", "$GAME.cardById.$THIS_ID"}]
      assert_same_binding(base_game([card("c1", %{})]) |> Map.delete("currentScopeIndex"), bindings)
      assert_same_binding(base_game([card("c1", %{})]) |> Map.delete("roomSlug"), bindings)
    end
  end

  describe "in-play gating" do
    test "whileInPlay and entersPlay rules still fire when their card enters and leaves play" do
      game =
        base_game([card("c1", %{})])
        |> add_card_rules("c1", %{
          "enter" => %{"type" => "entersPlay", "then" => [["LOG", "entered {{$THIS_ID}}"]]},
          "aura" => %{
            "type" => "whileInPlay",
            "onDo" => [["LOG", "aura on"]],
            "offDo" => [["LOG", "aura off"]]
          }
        })

      path = [["cardById", "c1", "inPlay"]]
      in_play = put_in(game, ["cardById", "c1", "inPlay"], true)
      {:ok, entered} = assert_same_dispatch(in_play, game, path, ["cardById", "c1"])
      assert Enum.sort(entered["messages"]) == ["aura on", "entered c1"]

      {:ok, left} = assert_same_dispatch(game, in_play, path, ["cardById", "c1"])
      assert left["messages"] == ["aura off"]

      {:ok, stayed_out} = assert_same_dispatch(game, game, path, ["cardById", "c1"])
      assert stayed_out["messages"] == []
    end

    test "rules of cards out of play leave the same variables behind" do
      game =
        base_game([card("c1", %{}), card("c2", %{"inPlay" => true})])
        |> add_card_rules("c1", %{
          "aura" => %{"type" => "whileInPlay", "priority" => 0, "listenTo" => ["/cardById/*/tokens"], "onDo" => [["LOG", "on"]]}
        })
        |> AutomationRules.implement_game_rules(%{
          "sees" => %{
            "type" => "trigger",
            "priority" => 1,
            "listenTo" => ["/cardById/*/tokens"],
            "condition" => true,
            "then" => [["LOG", "game rule sees {{$THIS_ID}}"]]
          }
        })

      changed = put_in(game, ["cardById", "c2", "tokens"], %{"damage" => 1})
      {:ok, result} = assert_same_dispatch(changed, game, [["cardById", "c2", "tokens"]], ["cardById", "c2"])
      assert result["messages"] == ["game rule sees c1"]
      assert result["variables"]["1"]["$THIS_ID"] == "c1"
    end

    test "a passive rule with neither onDo nor offDo still errors when out of play" do
      game = base_game([card("c1", %{})]) |> add_card_rules("c1", %{"bad" => %{"type" => "whileInPlay"}})
      assert {:error, message} = assert_same_dispatch(game, game, [["cardById", "c1", "inPlay"]], ["cardById", "c1"])
      assert message =~ "does not have an onDo or offDo"
    end

    test "unusual variables, scopes and card ids give the same result" do
      rules = %{
        "aura" => %{"type" => "whileInPlay", "listenTo" => ["/cardById/*/tokens"], "onDo" => [["LOG", "on {{$THIS.id}}"]]},
        "enter" => %{"type" => "entersPlay", "listenTo" => ["/cardById/*/tokens"], "then" => [["LOG", "enter"]]}
      }

      fake_card = card("fake", %{"inPlay" => true})

      for id <- ["c1", "{{$N}}", "$N", "parentCard", "a.b", "[0]"],
          variables <- [
            %{},
            %{"$GAME" => %{"cardById" => %{id => fake_card}}},
            %{"1" => %{"$GAME" => %{"cardById" => %{id => fake_card}}}},
            %{"1" => %{"$N" => "c1"}},
            %{"1" => "not a scope"},
            %{"3" => %{"$THIS" => fake_card}},
            %{"5" => %{"$GAME" => %{"cardById" => %{id => fake_card}}}},
            %{"2" => %{}}
          ],
          index <- [0, 1, 2] do
        game =
          base_game([card(id, %{}), card("c1", %{})])
          |> Map.put("variables", %{"$N" => "c1"})
          |> add_card_rules(id, rules)
          |> Map.put("variables", variables)
          |> Map.put("currentScopeIndex", index)

        changed = put_in(game, ["cardById", "c1", "tokens"], %{"damage" => 1})
        assert_same_dispatch(changed, game, [["cardById", "c1", "tokens"]], ["cardById", "c1"])
      end
    end

    test "rules of cards that are missing from the game give the same result" do
      game =
        base_game([card("c1", %{})])
        |> add_card_rules("c1", %{"aura" => %{"type" => "whileInPlay", "listenTo" => ["/playerData/*/threat"], "offDo" => [["LOG", "off"]]}})

      gone = Map.put(game, "cardById", %{})
      assert_same_dispatch(gone, game, [["playerData", "player1", "threat"]], ["playerData", "player1"])
      assert_same_dispatch(game, gone, [["playerData", "player1", "threat"]], ["playerData", "player1"])
      broken = Map.put(game, "cardById", "not a map")
      assert_same_dispatch(broken, game, [["playerData", "player1", "threat"]], ["playerData", "player1"])
    end

    test "conditions not gated on $THIS.inPlay are always evaluated" do
      game =
        base_game([card("c1", %{})])
        |> add_card_rules("c1", %{
          "fromDeck" => %{
            "type" => "trigger",
            "listenTo" => ["/playerData/player1/threat"],
            "condition" => ["NOT", "$THIS.inPlay"],
            "then" => [["LOG", "deck card reacts"]]
          }
        })

      {:ok, result} = assert_same_dispatch(game, game, [["playerData", "player1", "threat"]], ["playerData", "player1"])
      assert result["messages"] == ["deck card reacts"]
    end
  end

  # Random cards with random rules, then random changes to them.
  defp random_rule do
    side = Enum.random([nil, nil, "A", "B"])
    extra_listen = Enum.random([nil, ["/cardById/*/inPlay"], ["/cardById/*/tokens/damage"], ["/cardById/*/currentSide"]])
    user_condition = Enum.random([nil, nil, ["EQUAL", "$TARGET.controller", "player1"], ["GREATER_THAN", "$TARGET.tokens.damage", 0], "$UNDEFINED_VAR"])

    rule =
      case :rand.uniform(6) do
        1 -> %{"type" => "entersPlay", "then" => [["LOG", "enter {{$THIS_ID}} via {{$TARGET_ID}}"]]}
        2 -> %{"type" => "whileInPlay", "onDo" => [["LOG", "on {{$THIS_ID}}"]], "offDo" => [["LOG", "off {{$THIS_ID}}"]]}
        3 -> %{"type" => "whileInPlay", "onDo" => [["LOG", "on only {{$THIS_ID}}"]]}
        4 -> %{"type" => "whileInPlay", "offDo" => [["LOG", "off only {{$THIS_ID}}"]]}
        5 ->
          %{
            "type" => "passive",
            "listenTo" => ["/cardById/*/tokens/damage"],
            "condition" => ["AND", "$THIS.inPlay", ["GREATER_THAN", "$TARGET.tokens.damage", 1]],
            "onDo" => [["LOG", "hand-gated {{$THIS_ID}}"]]
          }
        6 ->
          %{
            "type" => "trigger",
            "listenTo" => ["/cardById/*/inPlay"],
            "condition" => ["EQUAL", "$TARGET.inPlay", true],
            "then" => [["LOG", "ungated {{$THIS_ID}}"]]
          }
      end

    rule
    |> then(&if(side && &1["type"] in ["entersPlay", "whileInPlay"], do: Map.put(&1, "side", side), else: &1))
    |> then(&if(extra_listen && &1["type"] in ["entersPlay", "whileInPlay"], do: Map.put(&1, "listenTo", extra_listen), else: &1))
    |> then(&if(user_condition && &1["type"] in ["entersPlay", "whileInPlay"], do: Map.put(&1, "condition", user_condition), else: &1))
  end

  defp random_card(id) do
    in_play = Enum.random([true, false, false, nil, :missing])
    c = card(id, %{"currentSide" => Enum.random(["A", "B"]), "controller" => Enum.random(["player1", "player2"]), "tokens" => %{"damage" => :rand.uniform(3) - 1}})
    if in_play == :missing, do: Map.delete(c, "inPlay"), else: Map.put(c, "inPlay", in_play)
  end

  defp random_change(game) do
    id = Enum.random(Map.keys(game["cardById"]))

    {key, value} =
      Enum.random([
        {"inPlay", Enum.random([true, false, nil])},
        {"currentSide", Enum.random(["A", "B"])},
        {"tokens", %{"damage" => :rand.uniform(3) - 1}}
      ])

    path = if key == "tokens", do: ["cardById", id, "tokens", "damage"], else: ["cardById", id, key]
    {put_in(game, ["cardById", id, key], value), [path], ["cardById", id]}
  end

  test "random cards, rules and changes dispatch exactly like the reference" do
    :rand.seed(:exsss, {7, 8, 9})

    results =
      for _ <- 1..3000 do
        ids = Enum.map(1..(:rand.uniform(5) + 1), &"c#{&1}")
        game = base_game(Enum.map(ids, &random_card/1))

        game =
          Enum.reduce(ids, game, fn id, acc ->
            rules = for i <- 1..:rand.uniform(3), into: %{}, do: {"r#{i}", random_rule()}
            add_card_rules(acc, id, rules)
          end)

        game =
          if :rand.uniform(3) == 1 do
            AutomationRules.implement_game_rules(game, %{
              "gameSees" => %{
                "type" => "trigger",
                "priority" => Enum.random([nil, 0, 99]),
                "listenTo" => ["/cardById/*/inPlay", "/cardById/*/tokens/damage"],
                "condition" => ["DEFINED", "$THIS_ID"],
                "then" => [["LOG", "game rule sees {{$THIS_ID}}"]]
              }
            })
          else
            game
          end

        game =
          case :rand.uniform(3) do
            1 -> game
            2 -> game |> Map.put("currentScopeIndex", 1) |> Map.put("variables", %{"1" => %{"$THIS" => "outer"}})
            3 -> game |> Map.put("variables", %{"1" => %{"$TARGET_ID" => "outer"}, "2" => %{"$THIS_ID" => "stale"}})
          end

        {changed, paths, target} = random_change(game)
        assert_same_dispatch(changed, game, paths, target)
      end

    # The scenarios cover rules firing, rules not firing and errors.
    assert Enum.any?(results, &match?({:error, _}, &1))
    assert Enum.any?(results, &match?({:ok, %{"messages" => [_ | _]}}, &1))
    assert Enum.any?(results, &match?({:ok, %{"messages" => []}}, &1))
  end
end
