defmodule DragnCardsGame.AutomationRules do
  @moduledoc """
  """
  require Logger
  alias DragnCardsGame.{GameUI, Evaluate, RuleMap}
  alias DragnCards.{Rooms, Plugins}

  def split_path_string(path_string) do
    path_string
    |> String.split("/")
    |> Enum.filter(&(&1 != ""))
  end

  def split_path_strings(path_strings) do
    paths = Enum.map(path_strings, &split_path_string/1)
    paths
  end

  def add_rule_to_game(game, rule, rule_id) do
    game
    |> put_in(["ruleById", rule_id], rule)
    |> add_rule_id_to_rule_map(rule, rule_id)
  end

  def add_rule_id_to_rule_map(game, rule, rule_id) do
    new_rule_map = rule["listenTo"]
    |> Enum.reduce(game["ruleMap"], fn (listen_to_string, acc) ->
      listen_to_path = Evaluate.evaluate(game, listen_to_string, ["add_rule_to_game", rule_id]) # Convert "/path/to/listen/to" to ["path", "to", "listen", "to"]
      RuleMap.add_to_rule_map(acc, listen_to_path, rule_id)
    end)
    put_in(game, ["ruleMap"], new_rule_map)
  end

  def merge_rule_maps(rule_map1, rule_map2) do
    Map.merge(rule_map1, rule_map2)
    |> Map.delete("abstract")
    |> Map.delete("inheritFrom")
  end

  def get_game_rule(game_rules, rule_id) do
    this_rule = game_rules[rule_id] || %{}
    parent_rule = if Map.has_key?(this_rule, "inheritFrom") do
      get_game_rule(game_rules, this_rule["inheritFrom"])
    else
      %{}
    end
    merge_rule_maps(parent_rule, this_rule)
  end

  def validate_rule(rule, rule_id) do
    if rule["type"] == nil do
      raise "Rule #{rule_id} does not have a type."
    end
    if rule["listenTo"] == nil do
      raise "Rule #{rule_id} does not have a listenTo."
    end
    rule
  end

  def implement_game_rules(game, rules) do
    Enum.reduce(rules, game, fn ({rule_id, rule}, acc) ->
      # Apply inheritance
      if rule["abstract"] == true do
        acc
      else
        this_rule = get_game_rule(rules, rule_id)
        this_rule = put_in(this_rule, ["category"], "game")
        validate_rule(this_rule, rule_id)
        add_rule_to_game(acc, this_rule, rule_id)
      end
    end)
  end

  def get_enters_play_condition(side) do
    curr_condition = "$THIS.inPlay"
    curr_condition = if side != nil do
      ["AND", curr_condition , ["EQUAL", "$THIS.currentSide", side]]
    else
      ["AND", curr_condition]
    end
    prev_condition = [["NOT", ["PREV", "$THIS.inPlay"]]]
    prev_condition = if side != nil do
      prev_condition ++ [["NOT_EQUAL", ["PREV", "$THIS.currentSide"], side]]
    else
      prev_condition
    end
    curr_condition ++ [["OR"] ++ prev_condition]
  end

  def get_in_play_condition(side) do
    curr_condition = "$THIS.inPlay"
    curr_condition = if side != nil do
      ["AND", curr_condition, ["EQUAL", "$THIS.currentSide", side]]
    else
      curr_condition
    end
  end

  def add_listen_to(listeners, listen_to) do
    if listen_to != nil do
      listeners ++ listen_to
    else
      listeners
    end
  end

  def add_condition(condition, new_condition) do
    if new_condition != nil do
      ["AND", condition, new_condition]
    else
      condition
    end
  end

  def add_listen_to_side(listen_to, side) do
    if side != nil do
      listen_to ++ ["/cardById/$THIS_ID/currentSide"]
    else
      listen_to
    end
  end

  def replace_this_id_with_card_id(rule, card_id) do
    listen_to = Enum.map(rule["listenTo"], fn path ->
      String.replace(path, "$THIS_ID", card_id)
    end)

    Map.put(rule, "listenTo", listen_to)
  end

  def preprocess_card_automation_rule(rule_id, rule, card_id) do
    rule_type = rule["type"]
    # then = [["MULTI_VAR", "$THIS_ID", card_id, "$THIS", "$GAME.cardById.#{card_id}"]] ++ rule["then"]
    # rule = Map.put(rule, "then", then)
    case rule_type do
      "entersPlay" ->
        listen_to = ["/cardById/$THIS_ID/inPlay"] |> add_listen_to_side(rule["side"]) |> add_listen_to(rule["listenTo"])
        condition = get_enters_play_condition(rule["side"]) |> add_condition(rule["condition"])
        rule
        |> Map.put("type", "trigger")
        |> Map.put("listenTo", listen_to)
        |> Map.put("condition", condition)
      "whileInPlay" ->
        listen_to = ["/cardById/$THIS_ID/inPlay"] |> add_listen_to_side(rule["side"]) |> add_listen_to(rule["listenTo"])
        condition = get_in_play_condition(rule["side"]) |> add_condition(rule["condition"])
        rule
        |> Map.put("type", "passive")
        |> Map.put("listenTo", listen_to)
        |> Map.put("condition", condition)
      _ ->
        rule
    end
    |> Map.put("this_id", card_id)
    |> Map.put("id", rule_id)
    |> replace_this_id_with_card_id(card_id)
    |> validate_rule(rule_id)
  end

  def preprocess_card_automation_rules(card_rules, card_id, database_id) do
    Enum.reduce(card_rules, %{}, fn({rule_id, rule}, acc) ->
      original_rule_id = rule_id
      rule_id = "#{rule_id}_#{card_id}"
      rule = preprocess_card_automation_rule(rule_id, rule, card_id)
      |> Map.put("originalRuleId", original_rule_id)
      |> Map.put("databaseId", database_id)
      Map.put(acc, rule_id, rule)
    end)
  end

  def get_card_automation(game_def, card_db_id) do
    this_automation = game_def["automation"]["cards"][card_db_id] || %{}
    parent_automation = if Map.has_key?(this_automation, "inheritFrom") do
      get_card_automation(game_def, this_automation["inheritFrom"])
    else
      %{}
    end
    merge_rule_maps(parent_automation, this_automation)
  end

  def implement_card_rules(game, game_def, card) do
    card_automation = get_card_automation(game_def, card["databaseId"])
    card_rules = get_in(card_automation, ["rules"])
    if is_map(card_rules) do
      preprocess_card_automation_rules(card_rules, card["id"], card["databaseId"])
      |> Enum.reduce(game, fn ({rule_id, rule}, acc) ->
        rule = put_in(rule, ["category"], "card")
        acc
        |> add_rule_to_game(rule, rule_id)
        |> add_rule_id_to_card(card, rule_id)
      end)
    else
      game
    end
  end

  def apply_card_rule_defaults(game, card) do
    defaults = get_in(game, ["automationDefaults", "cardRules"]) || %{}
    card_defaults = defaults[card["databaseId"]] || %{}
    rule_ids = get_in(game, ["cardById", card["id"], "ruleIds"]) || []
    Enum.reduce(rule_ids, game, fn rule_id, acc ->
      rule = get_in(acc, ["ruleById", rule_id])
      if rule && card_defaults[rule["originalRuleId"]] == true do
        acc = put_in(acc, ["ruleById", rule_id, "disabled"], true)
        Evaluate.evaluate(acc, ["LOG", "[system] Card rule '#{rule["originalRuleId"]}' disabled for card #{card["databaseId"]} by host preferences."])
      else
        acc
      end
    end)
  end

  def add_rule_id_to_card(game, card, rule_id) do
    update_in(game, ["cardById", card["id"], "ruleIds"], fn rule_ids ->
      case rule_ids do
        nil -> [rule_id]
        _ -> [rule_id | rule_ids]
      end
    end)
  end

  def remove_rule_from_game(game, rule_id) do
    # Remove the rule from the game state
    update_in(game, ["ruleById"], fn rules -> Map.delete(rules, rule_id) end)
  end

  def remove_rules_from_game(game, rule_ids) do
    # Remove multiple rules from the game state
    Enum.reduce(rule_ids, game, fn rule_id, acc -> remove_rule_from_game(acc, rule_id) end)
  end

  def apply_automation_rules_for_update_pathstrings(game, game_old, update_pathstrings, target_path, trace) do
    update_paths = split_path_strings(update_pathstrings)
    apply_automation_rules_for_update_paths(game, game_old, update_paths, target_path, trace)
  end

  def apply_automation_rules_for_update_paths(game, game_old, update_paths, target_path, trace) do
    if is_map(game["ruleMap"]) and game["automationEnabled"] == true do
      # Whether each game's variables allow the quick in-play check. The new
      # game's can only change when a rule runs.
      old_plain = plain_lookups?(game_old)

      {game, skipped, _new_plain} =
        update_paths
        |> RuleMap.get_ids_by_paths(game["ruleMap"])
        |> Enum.map(fn id -> get_in(game["ruleById"], [id]) end)
        |> Enum.sort_by(&(&1["priority"] || :infinity))
        |> Enum.reduce({game, nil, nil}, fn rule, {acc, skipped, new_plain} ->
          rule_trace = ["apply_automation_rule_wrapper #{rule["id"]}" | trace]
          gated = rule["disabled"] != true and gated_card_rule?(rule)
          new_plain = if gated and new_plain == nil, do: plain_lookups?(acc), else: new_plain

          cond do
            rule["disabled"] == true ->
              {acc, skipped, new_plain}

            gated and new_plain and skip_rule_for_card_out_of_play?(rule, old_plain and game_old, acc) ->
              # Running a rule always leaves a "prev_game" key (restored to its
              # earlier value, so nil if there was none).
              first = if skipped, do: elem(skipped, 0), else: {rule, rule_trace}
              {put_in(acc["prev_game"], acc["prev_game"]), {first, {rule, rule_trace}}, new_plain}

            true ->
              acc = bind_skipped_rule_vars(acc, skipped, target_path)
              {apply_automation_rule_wrapper(rule, target_path, game_old, acc, rule_trace), nil, nil}
          end
        end)

      bind_skipped_rule_vars(game, skipped, target_path)
    else
      game
    end
  end

  # A skipped rule does nothing except leave its $THIS/$TARGET variables in
  # the game, where later rules (and the rest of this update) can see them.
  # Only the last skipped rule's values survive, and the game cannot change
  # while rules are being skipped, so binding them just before the next rule
  # that runs (or at the end) leaves exactly what binding them each time would.
  # If binding fails, it would have failed first for the first skipped rule.
  defp bind_skipped_rule_vars(game, nil, _target_path), do: game

  defp bind_skipped_rule_vars(game, {{first_rule, first_trace}, {last_rule, last_trace}}, target_path) do
    try do
      Evaluate.bind_vars(game, rule_var_bindings(last_rule, target_path), ["game_new" | last_trace])
    rescue
      e ->
        Evaluate.bind_vars(game, rule_var_bindings(first_rule, target_path), ["game_new" | first_trace])
        reraise e, __STACKTRACE__
    end
  end

  def apply_automation_rule_wrapper(rule, target_path, game_old, game_new, trace) do
    if rule["disabled"] == true do
      game_new
    else
      apply_automation_rule_wrapper_inner(rule, target_path, game_old, game_new, trace)
    end
  end

  defp apply_automation_rule_wrapper_inner(rule, target_path, game_old, game_new, trace) do
    bindings = rule_var_bindings(rule, target_path)
    game_new = Evaluate.bind_vars(game_new, bindings, ["game_new" | trace])
    game_old = Evaluate.bind_vars(game_old, bindings, ["game_old" | trace])

    prev_prev_game = game_new["prev_game"]
    game_new = put_in(game_new["prev_game"], game_old)
    game_new = case rule["type"] do
      "trigger" ->
        apply_trigger_rule(rule, game_old, game_new, ["apply_trigger_rule #{rule['id']}" | trace])
      "passive" ->
        apply_passive_rule(rule, game_old, game_new, ["apply_passive_rule #{rule['id']}" | trace])
      _ ->
        game_new
    end
    put_in(game_new["prev_game"], prev_prev_game)
  end

  defp rule_var_bindings(rule, target_path) do
    this_bindings =
      if rule["this_id"] do
        [{"$THIS_ID", rule["this_id"]}, {"$THIS", "$GAME.cardById.$THIS_ID"}]
      else
        []
      end

    target_bindings =
      if is_list(target_path) and Enum.count(target_path) >= 2 do
        [{"$TARGET_ID", Enum.at(target_path, 1)}, {"$TARGET", "$GAME." <> Enum.at(target_path, 0) <> ".$TARGET_ID"}]
      else
        []
      end

    this_bindings ++ target_bindings
  end

  # Keys that OBJ_GET_BY_PATH treats specially.
  @special_path_keys ["currentFace", "stackParentCard", "parentCardIds", "parentCards", "parentCard"]

  # Card rules made from "entersPlay" and "whileInPlay" (and any other rule
  # whose condition starts with "$THIS.inPlay") can only do something while
  # their card is in play. Most cards are in decks most of the time, so check
  # that before binding variables and evaluating the condition. A trigger only
  # checks the new game; a passive rule acts when its condition changes, so it
  # needs both. A passive rule with neither onDo nor offDo raises, so it is
  # never skipped.
  defp gated_card_rule?(rule) do
    plain_id?(rule["this_id"]) and rule["this_id"] not in @special_path_keys and
      gated_by_in_play?(rule["condition"])
  end

  # game_old is false when its variables do not allow the quick check.
  defp skip_rule_for_card_out_of_play?(rule, game_old, game_new) do
    this_id = rule["this_id"]

    case rule["type"] do
      "trigger" ->
        out_of_play?(game_new, this_id)

      "passive" ->
        game_old != false and (rule["onDo"] != nil or rule["offDo"] != nil) and
          out_of_play?(game_new, this_id) and out_of_play?(game_old, this_id)

      _ ->
        false
    end
  end

  defp gated_by_in_play?("$THIS.inPlay"), do: true
  defp gated_by_in_play?(["AND", first | _]), do: gated_by_in_play?(first)
  defp gated_by_in_play?(_), do: false

  # An id that evaluates to itself.
  defp plain_id?(<<c, _::binary>> = id) when c not in [?$, ?/, ?[], do: :binary.match(id, "{{") == :nomatch
  defp plain_id?(_), do: false

  # Whether "$THIS.inPlay" is falsy, where $THIS is what the rule would bind:
  # "$GAME.cardById.$THIS_ID", evaluated one scope down. When the game passes
  # plain_lookups?/1, that is just the card in cardById. Anything unusual
  # counts as in play, so the rule runs as before.
  defp out_of_play?(game, this_id) do
    case game["cardById"] do
      %{^this_id => %{} = card} when not is_struct(card) -> !Map.get(card, "inPlay")
      _ -> false
    end
  end

  # Whether "$GAME..." evaluated one scope down means the game itself: no
  # variable named $GAME, and no leftover scopes below the current one (which
  # lookups would also search).
  defp plain_lookups?(game) do
    prev = game["currentScopeIndex"]
    vars = game["variables"]

    is_integer(prev) and prev >= 0 and is_map(vars) and not is_struct(vars) and
      not Enum.any?((prev + 2)..(prev + 5), &Map.has_key?(vars, Evaluate.scope_key(&1))) and
      not unusual_scopes?(vars, prev + 1)
  end

  # Lookups search scopes top_scope down to 1, then the globals. Scopes below
  # top_scope must exist (VAR creates top_scope itself) or the lookup takes a
  # slower path that this does not reproduce.
  defp unusual_scopes?(vars, top_scope) do
    Map.has_key?(vars, "$GAME") or
      Enum.any?(1..top_scope//1, fn i ->
        case Map.get(vars, Evaluate.scope_key(i)) do
          nil -> i < top_scope
          %{} = scope when not is_struct(scope) -> Map.has_key?(scope, "$GAME")
          _ -> true
        end
      end)
  end

  def apply_trigger_rule(rule, _game_old, game_new, trace) do
    if Evaluate.evaluate(game_new, rule["condition"], trace) do
      run_rule_code(game_new, rule, rule["then"], ["then" | trace])
      #Evaluate.evaluate(game_new, rule["then"], trace ++ [Jason.encode!("THEN")])
    else
      game_new
    end
  end

  def apply_passive_rule(rule, game_old, game_new, trace) do
    onBefore = Evaluate.evaluate(game_old, rule["condition"], ["game_old" | trace])
    onAfter = Evaluate.evaluate(game_new, rule["condition"], ["game_new" | trace])

    onDo = rule["onDo"]
    offDo = rule["offDo"]

    cond do
      onDo == nil && offDo == nil ->
        raise "Tried to trigger a passive rule that does not have an onDo or offDo."
      !onBefore && onAfter && onDo != nil ->
        run_rule_code(game_new, rule, onDo, ["onDo" | trace])
        #Evaluate.evaluate(game_new, onDo, trace ++ ["onDo"])
      onBefore && !onAfter && offDo != nil ->
        run_rule_code(game_new, rule, offDo, ["offDo" | trace])
        #Evaluate.evaluate(game_new, offDo, trace ++ ["offDo"])
      true ->
        game_new
    end
  end

  def var_statements_for_this_and_target(game) do
    Enum.reduce(["$THIS_ID", "$THIS", "$TARGET_ID", "$TARGET"], [], fn (var, acc) ->
      val = Evaluate.evaluate(game, var)
      if val != nil do
        acc ++ [["VAR", var, val]]
      else
        acc
      end
    end)
  end

  def run_rule_code(game, rule, rule_code, trace) do
    status = rule["autoRun"]["status"]
    cond do
      status == "prompt" or status == "promptYN" ->
        promptPlayerI = Evaluate.evaluate(game, rule["autoRun"]["promptPlayerI"], ["promptPlayerI" | trace])
        promptMessage = Evaluate.evaluate(game, rule["autoRun"]["promptMessage"], ["promptMessage" | trace])
        if promptPlayerI == nil do
          raise "Tried to confirm rule automation #{rule["id"]} with a null player."
        end
        var_statements = var_statements_for_this_and_target(game)
        #game = Evaluate.evaluate(game, ["TARGET_PLAYER_I", "$TARGET_ID", promptPlayerI, true])
        always_code = ["POINTER", [
          #["TARGET_PLAYER_I", "$THIS_ID", promptPlayerI, false],
          #["LOG", "{{$ALIAS_N}} picked always."],
          ["SET", "/ruleById/#{rule["id"]}/autoRun/status", "always"],
          var_statements ++ rule_code
        ]]
        yes_code = ["POINTER", [
          #["TARGET_PLAYER_I", "$THIS_ID", promptPlayerI, false],
          #["LOG", "{{$ALIAS_N}} picked yes."],
          var_statements ++ rule_code
        ]]
        no_code = nil
        never_code = ["POINTER", [
          #["TARGET_PLAYER_I", "$THIS_ID", promptPlayerI, false],
          ["SET", "/ruleById/#{rule["id"]}/autoRun/status", "never"]
        ]]
        prompt_id = if status == "promptYN" do
          Evaluate.evaluate(game, ["PROMPT", promptPlayerI, "confirmAutomationYN", promptMessage, yes_code, no_code])
        else
          Evaluate.evaluate(game, ["PROMPT", promptPlayerI, "confirmAutomationAYNN", promptMessage, always_code, yes_code, no_code, never_code])
        end

      status == "never" ->
        game
      true ->
        game = Evaluate.evaluate(game, rule_code, ["run_rule_code" | trace])
        game = if rule["category"] == "card" do
          unix_ms = DateTime.to_unix(DateTime.utc_now(), :millisecond)
          put_in(game, ["cardById", rule["this_id"], "triggeredTimestamp"], unix_ms)
        else
          game
        end
      end
  end

end
