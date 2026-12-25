defmodule DragnCardsGame.MoveRulePathsTest do
  @moduledoc """
  A card move triggers rules only for the card paths whose value it changed,
  like SET (skipped if the LotR plugin is not available).
  """
  use ExUnit.Case, async: false
  alias DragnCardsGame.{Evaluate, AutomationRules, PluginGameHelper}

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(DragnCards.Repo, ownership_timeout: :infinity)
    Ecto.Adapters.SQL.Sandbox.mode(DragnCards.Repo, {:shared, self()})
    :ok
  end

  defp watch(game, key) do
    AutomationRules.implement_game_rules(game, %{
      "watch_#{key}" => %{
        "type" => "trigger",
        "listenTo" => ["/cardById/*/#{key}"],
        "condition" => true,
        "then" => [["LOG", "#{key} {{$TARGET_ID}}"]]
      }
    })
  end

  defp logged(game, before), do: Enum.drop(game["messages"], length(before["messages"]))

  test "only changed paths trigger rules" do
    case PluginGameHelper.lotr_paths() do
      nil ->
        IO.puts("LotR plugin not found; skipping")

      {json, tsv} ->
        %{game: game} = PluginGameHelper.setup_game(json, tsv)

        game =
          game
          |> Evaluate.evaluate(["LOAD_CARDS", "coreLeadership"])
          |> Map.put("messages", [])
          |> watch("inPlay")
          |> watch("groupId")

        top = Evaluate.evaluate(game, "$GAME.groupById.player1Deck.parentCardIds.[0]")

        # Deck to discard: the card changes group but stays out of play.
        discarded = Evaluate.evaluate(game, ["MOVE_CARD", top, "player1Discard", 0])
        assert discarded["cardById"][top]["inPlay"] == false
        assert logged(discarded, game) == ["groupId #{top}"]

        # Deck to play: both change.
        played = Evaluate.evaluate(game, ["MOVE_CARD", top, "player1Play1", -1])
        assert played["cardById"][top]["inPlay"] == true
        assert Enum.sort(logged(played, game)) == Enum.sort(["groupId #{top}", "inPlay #{top}"])

        # Within the same group: neither changes.
        reordered = Evaluate.evaluate(game, ["MOVE_CARD", top, "player1Deck", -1])
        assert reordered["cardById"][top]["groupId"] == "player1Deck"
        assert logged(reordered, game) == []
    end
  end
end
