//
// chasm_dir - Classic Hewitt Actor Semantic Model for Director
//
// See https://github.com/organix/uFork/blob/main/docs/director.md
//

/*jslint global, long */

import chasm from "./chasm.js";
// export default Object.freeze({
//     sink_beh,
//     println_beh,
//     new_theater
// });
import dir from "./dir_data.js";
import tokenize from "./dir_tokenize.js";

let log = function log(/*...args*/) {
    return undefined;
};

let warn = function warn(...args) {
    globalThis.console.log("WARNING:", ...args);
};

//
// Create an actor behavior to execute a Director script.
//
function new_behavior(ast, block, state = dir.literal.dict()) {
    let interpret_operation;  // forward declaration

    function interpret_expression(expr, event, effect) {
        if (expr?.kind === "value") {
            return expr;
        }
        if (expr?.kind === "expression") {
            if (expr.value === "@@") {
                return dir.actor(event.target);
            }
            if (expr.value === "@") {
                return event.message;
            }
            if (expr.value === "create") {
                const beh = interpret_expression(expr.behavior, event, effect);
                let addr;
                if (expr.state === undefined) {
                    addr = effect.actor_create(new_behavior(ast, beh));
                } else {
                    addr = effect.actor_create(new_behavior(
                        ast,
                        beh,
                        interpret_expression(expr.state, event, effect)
                    ));
                }
                return dir.actor(addr);
            }
            if (expr.value === "list") {
                const seq = expr.elements.map(function interpret(expr) {
                    const element = interpret_expression(expr, event, effect);
                    return element;
                });
                return dir.literal.list(seq);
            }
            if (expr.value === "dict") {
                const seq = expr.bindings.map(function interpret(binding) {
                    const key = interpret_expression(binding.key, event, effect);
                    const value = interpret_expression(binding.value, event, effect);
                    return {key, value};
                });
                return dir.literal.dict(seq);
            }
            if (expr.value === "index") {
                const seq = interpret_expression(expr.sequence, event, effect);
                const key = interpret_expression(expr.index, event, effect);
                return dir.index_op(seq, key);
            }
            if (expr.value === "variable") {
                let key = dir.literal.text(expr.name);
                let value = dir.index_op(state, key);
                if (value === dir.UNDEF) {
                    value = ast.define[expr.name];
                    if (value === undefined) {
                        warn("undefined variable.", expr.name);
                        value = dir.UNDEF;
                    }
                }
                return value;
            }
            if (expr.value === "operation") {
                const iterpret = interpret_operation[expr.operator];
                if (typeof iterpret !== "function") {
                    warn("undefined operation.", expr.operator);
                    return dir.UNDEF;
                }
                const value = iterpret(expr.exprs, event, effect);
                return value;
            }
        }
        warn("'expression' or 'value' required.", expr);
        return dir.UNDEF;
    }

    function interpret_args(exprs, event, effect, type = undefined) {
        const value = [];
        for (const expr of exprs) {
            const arg = interpret_expression(expr, event, effect);
            if (type !== undefined && arg.type !== type) {
                warn(`${type} value required.`, arg);
                return undefined;
            }
            value.push(arg);
        }
        return value;
    }

    interpret_operation = {
        "Null": function interpret_Null(exprs, event, effect) {
            return dir.UNDEF;
        },
        "Boolean": function interpret_Boolean(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir.FALSE;
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return dir.FALSE;
            }
            if (arg.type === "Boolean") {
                return arg;
            }
            if (arg.type === "Number") {
                if (arg.value === 0) {
                    return dir.FALSE;
                }
                return dir.TRUE;
            }
            if (arg.type === "Text"
            || arg.type === "List"
            || arg.type === "Dict") {
                if (arg.value.length === 0) {
                    return dir.FALSE;
                }
                return dir.TRUE;
            }
            return dir.UNDEF;
        },
        "Number": function interpret_Number(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir.ZERO;
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return dir.ZERO;
            }
            if (arg.type === "Boolean") {
                if (arg.value) {
                    return dir.literal.number(1)
                }
                return dir.ZERO;
            }
            if (arg.type === "Number") {
                return arg;
            }
            if (arg.type === "Text") {
                const tokens = tokenize(arg.value);
                const token = tokens[0];
                if (token?.kind !== "number" || token?.context === "error") {
                    return dir.UNDEF;
                }
                return dir.literal.number(token.significand, token.base, token.exponent);
            }
            if (arg.type === "Dict") {
                let significand = 0;
                let base = 10;
                let exponent = 0;
                const s = dir.index_op(arg, dir.literal.text("significand"));
                if (s.type === "Number") {
                    significand = s.value;
                } else {
                    warn("`significand` required.", arg);
                    return dir.UNDEF;
                }
                const b = dir.index_op(arg, dir.literal.text("base"));
                if (b.type === "Number") {
                    base = b.value;
                }
                const e = dir.index_op(arg, dir.literal.text("exponent"));
                if (e.type === "Number") {
                    exponent = e.value;
                }
                return dir.literal.number(significand, base, exponent);
            }
            return dir.UNDEF;
        },
        "Text": function interpret_Text(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir.literal.text();
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return dir.literal.text("?");
            }
            if (arg.type === "Boolean") {
                if (arg.value) {
                    return dir.literal.text("True");
                }
                return dir.literal.text("False");
            }
            if (arg.type === "Number") {
                const {significand, base, exponent} = arg;
                let magnitude = significand;
                let sign = "";
                if (significand < 0) {
                    magnitude = -significand;
                    sign = "-";
                }
                if ((exponent === -1) && (base !== 10)) {
                    return dir.literal.text(`${sign}${magnitude}:${base}`);
                }
                const based = magnitude.toString(base);
                if (exponent !== 0) {
                    return dir.literal.text(`${sign}${base}^${exponent}#${based}`);
                }
                if (base !== 10) {
                    return dir.literal.text(`${sign}${base}#${based}`);
                }
                return dir.literal.text(`${sign}${based}`);
            }
            if (arg.type === "Text") {
                return arg;
            }
            if (arg.type === "Type") {
                return dir.literal.text(arg.value);
            }
            return dir.UNDEF;
        },
        "List": function interpret_List(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return dir.UNDEF;
            }
            return dir.literal.list(args);
        },
        "Dict": function interpret_Dict(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir.literal.dict();
            }
            if (exprs.length === 1) {
                const arg = interpret_expression(exprs[0], event, effect);
                if (arg.type === "Number") {
                    return dir.literal.dict([
                        {
                            key: dir.literal.text("significand"),
                            value: dir.literal.number(arg.significand)
                        },
                        {
                            key: dir.literal.text("base"),
                            value: dir.literal.number(arg.base)
                        },
                        {
                            key: dir.literal.text("exponent"),
                            value: dir.literal.number(arg.exponent)
                        }
                    ]);
                }
            }
            warn("No conversion to Dict.", exprs);
            return dir.UNDEF;
        },
        "Actor": function interpret_Actor(exprs, event, effect) {
            warn("No conversion to Actor.", exprs);
            return dir.UNDEF;
        },
        "Script": function interpret_Script(exprs, event, effect) {
            warn("No conversion to Script.", exprs);
            return dir.UNDEF;
        },
        "Type": function interpret_Type(exprs, event, effect) {
            if (exprs.length === 1) {
                const arg = interpret_expression(exprs[0], event, effect);
                if (arg.type === "Text") {
                    const value = dir.constant[arg.value];
                    if (value?.type === "Type") {
                        return value;
                    }
                }
            }
            return dir.UNDEF;
        },
        "not": function interpret_not(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("not[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg === dir.FALSE) {
                return dir.TRUE;
            }
            if (arg === dir.TRUE) {
                return dir.FALSE;
            }
            warn("Boolean value required.", arg);
            return dir.UNDEF;  // Boolean value required
        },
        "or": function interpret_or(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    warn("Boolean value required.", arg);
                    return dir.UNDEF;  // Boolean value required
                }
                if (arg === dir.TRUE) {
                    return dir.TRUE;
                }
            }
            return dir.FALSE;
        },
        "and": function interpret_and(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    warn("Boolean value required.", arg);
                    return dir.UNDEF;  // Boolean value required
                }
                if (arg === dir.FALSE) {
                    return dir.FALSE;
                }
            }
            return dir.TRUE;
        },
        "eq": function interpret_eq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("eq of nothing.");
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (dir.equal_op(witness, arg) !== dir.TRUE) {
                        return dir.FALSE;
                    }
                }
            }
            return dir.TRUE;
        },
        "neq": function interpret_neq(exprs, event, effect) {
            if (exprs.length !== 2) {
                warn("neq[] requires exactly 2 arguments.", exprs);
                return dir.UNDEF;
            }
            const witness = interpret_expression(exprs[0], event, effect);
            const arg = interpret_expression(exprs[1], event, effect);
            if (dir.equal_op(witness, arg) === dir.TRUE) {
                return dir.FALSE;
            }
            return dir.TRUE;
        },
        "lt": function interpret_lt(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("lt of nothing.");
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return dir.UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return dir.UNDEF;  // Number value required
                    }
                    if (witness.value < arg.value) {
                        witness = arg;
                    } else {
                        return dir.FALSE;
                    }
                }
            }
            return dir.TRUE;
        },
        "leq": function interpret_leq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("leq of nothing.");
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return dir.UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return dir.UNDEF;  // Number value required
                    }
                    if (witness.value <= arg.value) {
                        witness = arg;
                    } else {
                        return dir.FALSE;
                    }
                }
            }
            return dir.TRUE;
        },
        "gt": function interpret_gt(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("gt of nothing.");
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return dir.UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return dir.UNDEF;  // Number value required
                    }
                    if (witness.value > arg.value) {
                        witness = arg;
                    } else {
                        return dir.FALSE;
                    }
                }
            }
            return dir.TRUE;
        },
        "geq": function interpret_geq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("geq of nothing.");
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return dir.UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return dir.UNDEF;  // Number value required
                    }
                    if (witness.value >= arg.value) {
                        witness = arg;
                    } else {
                        return dir.FALSE;
                    }
                }
            }
            return dir.TRUE;
        },
        "neg": function interpret_neg(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("neg[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.neg_op(arg);
        },
        "add": function interpret_add(exprs, event, effect) {
            let n = 0;
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Number") {
                    warn("Number value required.", arg);
                    return dir.UNDEF;  // Number value required
                }
                n += arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                warn("Integer required.", n);
                return dir.UNDEF;  // FIXME: support non-Integer results
            }
            return dir.literal.number(n);
        },
        "sub": function interpret_sub(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("sub of nothing.");
                // FIXME: should this be `dir.ZERO`
                return dir.UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return dir.UNDEF;  // Number value required
                    }
                    if (exprs.length < 2) {
                        return dir.neg_op(witness);
                    }
                } else {
                    // subtract arg from witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return dir.UNDEF;  // Number value required
                    }
                    witness = dir.literal.number(witness.value - arg.value);
                }
            }
            return witness;
        },
        "mul": function interpret_mul(exprs, event, effect) {
            let n = 1;
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Number") {
                    warn("Number value required.", arg);
                    return dir.UNDEF;  // Number value required
                }
                n *= arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                warn("Integer required.", n);
                return dir.UNDEF;  // FIXME: support non-Integer results
            }
            return dir.literal.number(n);
        },
        "floor": function interpret_floor(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("floor[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.floor_op(arg);
        },
        "trunc": function interpret_trunc(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("trunc[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.trunc_op(arg);
        },
        "ceil": function interpret_ceil(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("ceil[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.ceil_op(arg);
        },
        "min": function interpret_min(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return dir.UNDEF;
            }
            return dir.min_op(...args);
        },
        "max": function interpret_max(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return dir.UNDEF;
            }
            return dir.max_op(...args);
        },
        "join": function interpret_join(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return dir.UNDEF;
            }
            return dir.join_op(...args);
        },
        "members": function interpret_members(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("members[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.members_op(arg);
        },
        "keys": function interpret_keys(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("keys[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.keys_op(arg);
        },
        "prune": function interpret_prune(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("prune[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.prune_op(arg);
        },
        "slice": function interpret_slice(exprs, event, effect) {
            if (exprs.length !== 2 && exprs.length !== 3) {
                warn("slice[] requires 2 or 3 argument.", exprs);
                return dir.UNDEF;
            }
            const seq = interpret_expression(exprs[0], event, effect);
            const from = interpret_expression(exprs[1], event, effect);
            if (from.type !== "Number" || from.value < 0
            || !Number.isSafeInteger(from.value)) {
                warn("Natural slice.from index required.", from);
                return dir.UNDEF;
            }
            if (exprs.length === 2) {
                return dir.slice_op(seq, from.value);
            }
            const upto = interpret_expression(exprs[2], event, effect);
            if (upto.type !== "Number" || upto.value < 0
            || !Number.isSafeInteger(upto.value)) {
                warn("Natural slice.upto index required.", upto);
                return dir.UNDEF;
            }
            return dir.slice_op(seq, from.value, upto.value);
        },
        "length": function interpret_length(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("length[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return dir.length_op(arg);
        },
        "index_of": function interpret_index_of(exprs, event, effect) {
            if (exprs.length !== 2) {
                warn("index_of[] requires exactly 2 arguments.", exprs);
                return dir.UNDEF;
            }
            const seq = interpret_expression(exprs[0], event, effect);
            const value = interpret_expression(exprs[1], event, effect);
            return dir.index_of_op(seq, value);
        },
        "type_of": function interpret_type_of(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("type_of[] requires exactly 1 argument.", exprs);
                return dir.UNDEF;
            }
            const expr = exprs[0];
            const arg = interpret_expression(expr, event, effect);
            const value = dir.constant[arg.type];
            if (value === undefined) {
                warn("type_of[] not defined for", arg);
                return dir.UNDEF;
            }
            return value;
        }
    };

    function interpret_block(block, event, effect) {
        if (block?.kind !== "value" || block.type !== "Script") {
            warn("Script value required.", block);
            return false;  // block script must be an array
        }
        const script = block.value;
        if (typeof(script.length) !== "number" || script.length < 1) {
            warn("Block script must be an array.", script);
            return false;  // block script must be an array
        }
        for (const stmt of script) {
            if (stmt?.kind !== "statement") {
                warn("Script statement required.", stmt);
                return false;  // script statement required
            }
            if (stmt.value === "commit") {
                break;  // transaction commit
            }
            if (stmt.value === "abort") {
                const reason = interpret_expression(stmt.expr, event, effect);
                warn("ABORT!", reason);
                return false;  // transaction abort
            }
            if (stmt.value === "nothing") {
                /* no effect */
            } else if (stmt.value === "let") {
                /* assign to actor state */
                const key = dir.literal.text(stmt.name);
                const value = interpret_expression(stmt.expr, event, effect);
                const binding = dir.literal.dict([{key, value}]);
                state = dir.join_op(binding, state);  // FIXME: should call `prune_op` too?
            } else if (stmt.value === "send") {
                const message = interpret_expression(stmt.message, event, effect);
                const target = interpret_expression(stmt.target, event, effect);
                if (target?.kind !== "value" || target.type !== "Actor") {
                    warn("Actor target required.", target);
                    return false;  // target must be an actor
                }
                effect.actor_send(target.address, message);
            } else if (stmt.value === "become") {
                const beh = interpret_expression(stmt.behavior, event, effect);
                let actor;
                if (stmt.state === undefined) {
                    // FIXME: do we need to copy `state` here?
                    effect.actor_become(new_behavior(ast, beh, state));
                } else {
                    effect.actor_become(new_behavior(
                        ast,
                        beh,
                        interpret_expression(stmt.state, event, effect)
                    ));
                }
            } else if (stmt.value === "if/else") {
                const cond = interpret_expression(stmt.condition, event, effect);
                if (cond === dir.TRUE) {
                    const block = interpret_expression(stmt.consequence, event, effect);
                    if (!interpret_block(block, event, effect)) {
                        return false;  // block failed
                    }
                } else if (cond === dir.FALSE) {
                    const block = interpret_expression(stmt.alternative, event, effect);
                    if (!interpret_block(block, event, effect)) {
                        return false;  // block failed
                    }
                } else {
                    warn("Boolean condition required.", cond);
                    return false;  // undefined condition
                }
            } else if (stmt.value === "do") {
                const block = interpret_expression(stmt.expr, event, effect);
                if (!interpret_block(block, event, effect)) {
                    return false;  // block failed
                }
            } else {
                warn("Unknown script element.", stmt);
                return false;  // unknown script element
            }
        }
        // block completed successfully
        state = dir.prune_op(state);
        return true;
    }

    function interpret_script(event, effect) {
        return interpret_block(block, event, effect);
    }

    /*
    Object.defineProperties(interpret_script, {
        state: {
            get() {
                return state;
            }
        }
    });
    */
    return interpret_script;
}

const boot_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// boot:  // {} <- {dev_caps}
//     let debug_dev be @["debug"]
//     let n be 42 * 10
//     send {"answer": n} to debug_dev
            "boot": dir.script.block([
                dir.script.let(
                    "debug_dev",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("debug")
                    )
                ),
                dir.script.let(
                    "n",
                    dir.expression.operation(
                        "mul",
                        dir.literal.number(42),
                        dir.literal.number(10)
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("answer"),
                            value: dir.expression.variable("n")
                        }
                    ]),
                    dir.expression.variable("debug_dev")
                )
            ])
        },
        export: []
    }
};

const dict_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// boot:  // {} <- {dev_caps}
//     let cust be @.debug
//     let d be {
//         "foo": ?
//         42: False
//     } ^ {} ^ {
//         "bar": 144
//         "foo": -1
//         42: True
//     }
//     send {
//         "d": d
//         "length[d]": length[d]
//         "slice[d,2,4]", slice[d,2,4]
//     } to cust
//     send {"members[d]": members[d]} to cust
//     send {"prune[d]": prune[d]) to cust
//     let k be keys[d]
//     send ("k=keys[d]": k, "length[k]": length[k]} to cust
            "boot": dir.script.block([
                dir.script.let(
                    "cust",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("debug")
                    )
                ),
                dir.script.let(
                    "d",
                    dir.expression.operation("join",
                        dir.expression.dict([
                            {
                                key: dir.literal.text("foo"),
                                value: dir.UNDEF
                            },
                            {
                                key: dir.literal.number(42),
                                value: dir.FALSE
                            }
                        ]),
                        dir.literal.dict([]),
                        dir.literal.dict([
                            {
                                key: dir.literal.text("bar"),
                                value: dir.literal.number(144)
                            },
                            {
                                key: dir.literal.text("foo"),
                                value: dir.literal.number(-1)
                            },
                            {
                                key: dir.literal.number(42),
                                value: dir.TRUE
                            }
                        ])
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("d"),
                            value: dir.expression.variable("d")
                        },
                        {
                            key: dir.literal.text("length[d]"),
                            value: dir.expression.operation("length",
                                dir.expression.variable("d")
                            )
                        },
                        {
                            key: dir.literal.text("slice[d,2,4]"),
                            value: dir.expression.operation("slice",
                                dir.expression.variable("d"),
                                dir.literal.number(2),
                                dir.literal.number(4)
                            )
                        }
                    ]),
                    dir.expression.variable("cust")
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("members[d]"),
                            value: dir.expression.operation("members",
                                dir.expression.variable("d")
                            )
                        }
                    ]),
                    dir.expression.variable("cust")
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("prune[d]"),
                            value: dir.expression.operation("prune",
                                dir.expression.variable("d")
                            )
                        }
                    ]),
                    dir.expression.variable("cust")
                ),
                dir.script.let(
                    "k",
                    dir.expression.operation("keys",
                        dir.expression.variable("d")
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("k=keys[d]"),
                            value: dir.expression.variable("k")
                        },
                        {
                            key: dir.literal.text("length[k]"),
                            value: dir.expression.operation("length",
                                dir.expression.variable("k")
                            )
                        }
                    ]),
                    dir.expression.variable("cust")
                )
            ])
        },
        export: []
    }
};

const fac_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// fac_svc: // {} <- {"cust", "n"}
//     let n be @.n
//     if n > 1
//         send {
//             "n": n
//         } to create ifac_beh with {
//             "cust": @.cust
//             "value": n
//         }
//     elif type_of[n] == Number
//         send {"value": 1} to @.cust
//     else
//         send {"value": ?} to @.cust
            "fac_svc": dir.script.block([
                dir.script.let(
                    "n",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("n")
                    )
                ),
                dir.script["if/else"](
                    dir.expression.operation("gt",
                        dir.expression.variable("n"),
                        dir.literal.number(1)
                    ),
                    dir.script.block([  // consequence
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("n"),
                                    value: dir.expression.variable("n")
                                }
                            ]),
                            dir.expression.create(
                                dir.expression.variable("ifac_beh"),
                                dir.expression.dict([
                                    {
                                        key: dir.literal.text("cust"),
                                        value: dir.expression.index(
                                            dir.expression.message(),
                                            dir.literal.text("cust")
                                        )
                                    },
                                    {
                                        key: dir.literal.text("value"),
                                        value: dir.expression.variable("n")
                                    }
                                ])
                            )
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script["if/else"](
                            dir.expression.operation("type_of",
                                dir.expression.variable("n")
                            ),
                            dir.script.block([  // consequence
                                dir.script.send(
                                    dir.expression.dict([
                                        {
                                            key: dir.literal.text("value"),
                                            value: dir.literal.number(1)
                                        }
                                    ]),
                                    dir.expression.index(
                                        dir.expression.message(),
                                        dir.literal.text("cust")
                                    )
                                )
                            ]),
                            dir.script.block([  // alternative
                                dir.script.send(
                                    dir.expression.dict([
                                        {
                                            key: dir.literal.text("value"),
                                            value: dir.UNDEF
                                        }
                                    ]),
                                    dir.expression.index(
                                        dir.expression.message(),
                                        dir.literal.text("cust")
                                    )
                                )
                            ])
                        )
                    ])
                )
            ]),
// ifac_beh: // {"cust", "value"} <- {"n"}
//     let n be @.n - 1
//     if n > 1
//         let value be value * n
//         send {"n": n} to @@
//     else
//         send {"value": value} to cust
            "ifac_beh": dir.script.block([
                dir.script.let(
                    "n",
                    dir.expression.operation("sub",
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("n")
                        ),
                        dir.literal.number(1)
                    )
                ),
                dir.script["if/else"](
                    dir.expression.operation("gt",
                        dir.expression.variable("n"),
                        dir.literal.number(1)
                    ),
                    dir.script.block([  // consequence
                        dir.script.let(
                            "value",
                            dir.expression.operation("mul",
                                dir.expression.variable("value"),
                                dir.expression.variable("n")
                            )
                        ),
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("n"),
                                    value: dir.expression.variable("n")
                                }
                            ]),
                            dir.expression.self()
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("value"),
                                    value: dir.expression.variable("value")
                                }
                            ]),
                            dir.expression.variable("cust")
                        )
                    ])
                )
            ]),
// boot:  // {} <- {dev_caps}
//     let fac be create fac_svc
//     send {"cust": @.debug, "n": 6} to fac  // => 720
            "boot": dir.script.block([
                dir.script.let(
                    "fac",
                    dir.expression.create(
                        dir.expression.variable("fac_svc")
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("cust"),
                            value: dir.expression.index(
                                dir.expression.message(),
                                dir.literal.text("debug")
                            )
                        },
                        {
                            key: dir.literal.text("n"),
                            value: dir.literal.number(6)
                        }
                    ]),
                    dir.expression.variable("fac")
                )
            ])
        },
        export: []
    }
};

const fib_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// fib_svc:  // {} <- {"cust", "n"}
//     if @.n > 1
//         let k_fib be create fib_k0 with {"cust": @.cust}
//         send {"cust": k_fib, "n": (@.n - 1)} to @@
//         send {
//             "cust": k_fib
//             "n": (@.n - 2)
//         } to create fib_svc
//     else
//         send {"value": @.n} to @.cust
            "fib_svc": dir.script.block([
                dir.script["if/else"](
                    dir.expression.operation("gt",
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("n")
                        ),
                        dir.literal.number(1)
                    ),
                    dir.script.block([  // consequence
                        dir.script.let(
                            "k_fib",
                            dir.expression.create(
                                dir.expression.variable("fib_k0"),
                                dir.expression.dict([
                                    {
                                        key: dir.literal.text("cust"),
                                        value: dir.expression.index(
                                            dir.expression.message(),
                                            dir.literal.text("cust")
                                        )
                                    }
                                ])
                            )
                        ),
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("cust"),
                                    value: dir.expression.variable("k_fib")
                                },
                                {
                                    key: dir.literal.text("n"),
                                    value: dir.expression.operation("sub",
                                        dir.expression.index(
                                            dir.expression.message(),
                                            dir.literal.text("n")
                                        ),
                                        dir.literal.number(1)
                                    )
                                }
                            ]),
                            dir.expression.self()
                        ),
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("cust"),
                                    value: dir.expression.variable("k_fib")
                                },
                                {
                                    key: dir.literal.text("n"),
                                    value: dir.expression.operation("sub",
                                        dir.expression.index(
                                            dir.expression.message(),
                                            dir.literal.text("n")
                                        ),
                                        dir.literal.number(2)
                                    )
                                }
                            ]),
                            dir.expression.create(
                                dir.expression.variable("fib_svc"),
                                dir.expression.dict([])
                            )
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("value"),
                                    value: dir.expression.index(
                                        dir.expression.message(),
                                        dir.literal.text("n")
                                    )
                                }
                            ]),
                            dir.expression.index(
                                dir.expression.message(),
                                dir.literal.text("cust")
                            )
                        )
                    ])
                )
            ]),
// fib_k0:  // {"cust"} <- {"value"}
//     let value be @.value
//     become fib_k1
            "fib_k0": dir.script.block([
                dir.script.let(
                    "value",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("value")
                    )
                ),
                dir.script.become(
                    dir.expression.variable("fib_k1")
                )
            ]),
// fib_k1:  // {"cust", "value"} <- {"value"}
//     send {"value": (value + @.value)} to cust
            "fib_k1": dir.script.block([
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("value"),
                            value: dir.expression.operation("add",
                                dir.expression.variable("value"),
                                dir.expression.index(
                                    dir.expression.message(),
                                    dir.literal.text("value")
                                )
                            )
                        }
                    ]),
                    dir.expression.variable("cust")
                )
            ]),
// boot:  // {} <- {dev_caps}
//     let debug_dev be @["debug"]
//     let fib be create fib_svc
//     send {"cust": debug_dev, "n": 6} to fib  // => 8
            "boot": dir.script.block([
                dir.script.let(
                    "debug_dev",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("debug")
                    )
                ),
                dir.script.let(
                    "fib",
                    dir.expression.create(
                        dir.expression.variable("fib_svc")
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("cust"),
                            value: dir.expression.variable("debug_dev")
                        },
                        {
                            key: dir.literal.text("n"),
                            value: dir.literal.number(6)
                        }
                    ]),
                    dir.expression.variable("fib")
                )
            ])
        },
        export: []
    }
};

const cell_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// cell_beh:  // {"value"} <- {"cust", "req": "read"}
//            //            | {"cust", "req": "write", "new_value"}
//            //            | {"cust", "req": "CAS", "old_value", "new_value"}
//     let method be {
//         "read": cell_read
//         "write": cell_write
//         "CAS": cell_CAS
//     }[@.req]
//     if type_of[method] != Script
//         abort "Unknown method: " ^ Text[@.req]
//     do method
            "cell_beh": dir.script.block([
                dir.script.let(
                    "method",
                    dir.expression.index(
                        dir.expression.dict([
                            {
                                key: dir.literal.text("read"),
                                value: dir.expression.variable("cell_read")
                            },
                            {
                                key: dir.literal.text("write"),
                                value: dir.expression.variable("cell_write")
                            },
                            {
                                key: dir.literal.text("CAS"),
                                value: dir.expression.variable("cell_CAS")
                            }
                        ]),
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("req")
                        )
                    )
                ),
                dir.script["if/else"](
                    dir.expression.operation("neq",
                        dir.expression.operation("type_of",
                            dir.expression.variable("method")
                        ),
                        dir.constant.Script
                    ),
                    dir.script.block([  // consequence
                        dir.script.abort(
                            dir.expression.operation("join",
                                dir.literal.text("Unknown method: "),
                                dir.expression.operation("Text",
                                    dir.expression.index(
                                        dir.expression.message(),
                                        dir.literal.text("req")
                                    )
                                )
                            )
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.nothing()
                    ])
                ),
                dir.script.do(
                    dir.expression.variable("method")
                )
            ]),
// cell_read:  // {"value"} <- {"cust", "req": "read"}
//     send {"value": value} to @.cust
            "cell_read": dir.script.block([
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("value"),
                            value: dir.expression.variable("value")
                        }
                    ]),
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("cust")
                    )
                )
            ]),
// cell_write:  // {"value"} <- {"cust", "req": "write", "new_value"}
//     let value be @.new_value
//     send {"sync": @@} to @.cust
            "cell_write": dir.script.block([
                dir.script.let(
                    "value",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("new_value")
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("sync"),
                            value: dir.expression.self()
                        }
                    ]),
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("cust")
                    )
                )
            ]),
// cell_CAS:  // {"value"} <- {"cust", "req": "CAS", "old_value", "new_value"}
//     do cell_read
//     if value == @.old_value
//         let value be @.new_value
            "cell_CAS": dir.script.block([
                dir.script.do(
                    dir.expression.variable("cell_read")
                ),
                dir.script["if/else"](
                    dir.expression.operation("eq",
                        dir.expression.variable("value"),
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("old_value")
                        )
                    ),
                    dir.script.block([  // consequence
                        dir.script.let(
                            "value",
                            dir.expression.index(
                                dir.expression.message(),
                                dir.literal.text("new_value")
                            )
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.nothing()
                    ])
                )
            ]),
// cell_add_beh:  // {"old_value", "amount", "cell"} <- {"value"}
//     if old_value != @.value
//         let old_value be @.value
//         send {
//             "cust": @@
//             "req": "CAS"
//             "old_value": old_value
//             "new_value": old_value + amount
//         } to cell
            "cell_add_beh": dir.script.block([
                dir.script["if/else"](
                    dir.expression.operation("neq",
                        dir.expression.variable("old_value"),
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("value")
                        )
                    ),
                    dir.script.block([  // consequence
                        dir.script.let(
                            "old_value",
                            dir.expression.index(
                                dir.expression.message(),
                                dir.literal.text("value")
                            )
                        ),
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("cust"),
                                    value: dir.expression.self()
                                },
                                {
                                    key: dir.literal.text("req"),
                                    value: dir.literal.text("CAS")
                                },
                                {
                                    key: dir.literal.text("old_value"),
                                    value: dir.expression.variable("old_value")
                                },
                                {
                                    key: dir.literal.text("new_value"),
                                    value: dir.expression.operation("add",
                                        dir.expression.variable("old_value"),
                                        dir.expression.variable("amount")
                                    )
                                }
                            ]),
                            dir.expression.variable("cell")
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.nothing()
                    ])
                )
            ]),
// delay_beh:  // {"target", "message"} <- {"delay"}
//     if @.delay > 0
//         send {"delay", @.delay - 1} to @@
//     else
//         send message to target
//         become
//             nothing
            "delay_beh": dir.script.block([
                dir.script["if/else"](
                    dir.expression.operation("gt",
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("delay")
                        ),
                        dir.literal.number(0)
                    ),
                    dir.script.block([  // consequence
                        dir.script.send(
                            dir.expression.dict([
                                {
                                    key: dir.literal.text("delay"),
                                    value: dir.expression.operation("sub",
                                        dir.expression.index(
                                            dir.expression.message(),
                                            dir.literal.text("delay")
                                        ),
                                        dir.literal.number(1)
                                    )
                                }
                            ]),
                            dir.expression.self()
                        )
                    ]),
                    dir.script.block([  // alternative
                        dir.script.send(
                            dir.expression.variable("message"),
                            dir.expression.variable("target")
                        ),
                        dir.script.become(
                            dir.script.block([
                                dir.script.nothing()
                            ])
                        )
                    ])
                )
            ]),
// boot:  // {} <- {dev_caps}
//     let debug_dev be @["debug"]
//     let cell be create cell_beh with {"value": 0}
//     send {
//         "value": 0
//     } to create cell_add_beh with {
//         "amount": 1
//         "cell": cell
//     }
//     send {
//         "value": 0
//     } to create cell_add_beh with {
//         "amount": 10
//         "cell": cell
//     }
//     send {
//         "value": 0
//     } to create cell_add_beh with {
//         "amount": 100
//         "cell": cell
//     }
//     send {
//         "delay": 12
//     } to create delay_beh with {
//         "target": cell
//         "message": {"cust": debug_dev, "req": "read"}
//     }
            "boot": dir.script.block([
                dir.script.let(
                    "debug_dev",
                    dir.expression.index(
                        dir.expression.message(),
                        dir.literal.text("debug")
                    )
                ),
                dir.script.let(
                    "cell",
                    dir.expression.create(
                        dir.expression.variable("cell_beh"),
                        dir.expression.dict([
                            {
                                key: dir.literal.text("value"),
                                value: dir.literal.number(0)
                            },
                        ])
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("value"),
                            value: dir.literal.number(0)
                        },
                    ]),
                    dir.expression.create(
                        dir.expression.variable("cell_add_beh"),
                        dir.expression.dict([
                            {
                                key: dir.literal.text("amount"),
                                value: dir.literal.number(1)
                            },
                            {
                                key: dir.literal.text("cell"),
                                value: dir.expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("value"),
                            value: dir.literal.number(0)
                        },
                    ]),
                    dir.expression.create(
                        dir.expression.variable("cell_add_beh"),
                        dir.expression.dict([
                            {
                                key: dir.literal.text("amount"),
                                value: dir.literal.number(10)
                            },
                            {
                                key: dir.literal.text("cell"),
                                value: dir.expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("value"),
                            value: dir.literal.number(0)
                        },
                    ]),
                    dir.expression.create(
                        dir.expression.variable("cell_add_beh"),
                        dir.expression.dict([
                            {
                                key: dir.literal.text("amount"),
                                value: dir.literal.number(100)
                            },
                            {
                                key: dir.literal.text("cell"),
                                value: dir.expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("delay"),
                            value: dir.literal.number(12)
                        }
                    ]),
                    dir.expression.create(
                        dir.expression.variable("delay_beh"),
                        dir.expression.dict([
                            {
                                key: dir.literal.text("target"),
                                value: dir.expression.variable("cell")
                            },
                            {
                                key: dir.literal.text("message"),
                                value: dir.expression.dict([
                                    {
                                        key: dir.literal.text("cust"),
                                        value: dir.expression.variable("debug_dev")
                                    },
                                    {
                                        key: dir.literal.text("req"),
                                        value: dir.literal.text("read")
                                    }
                                ])
                            }
                        ])
                    )
                )
            ])
        },
        export: []
    }
};

// 5:8 = 0.675 = 8^-1#5 = 10^-3#675
const ratio_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
// boot:  // {} <- {dev_caps}
//     let n be Number["5:8"]
//     send {"n": n} to @@
//     become step_1 with @
            "boot": dir.script.block([
                dir.script.let(
                    "n",
                    dir.expression.operation(
                        "Number",
                        dir.literal.text("5:8")
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("n"),
                            value: dir.expression.variable("n")
                        }
                    ]),
                    dir.expression.self()
                ),
                dir.script.become(
                    dir.expression.variable("step_1"),
                    dir.expression.message(),
                )
            ]),
// step_1:  // {dev_caps} <- {n}
//     send Dict[@.n] to @@
//     become step_2
            "step_1": dir.script.block([
                dir.script.send(
                    dir.expression.operation("Dict",
                        dir.expression.index(
                            dir.expression.message(),
                            dir.literal.text("n")
                        ),
                    ),
                    dir.expression.self()
                ),
                dir.script.become(
                    dir.expression.variable("step_2")
                )
            ]),
// step_2:  // {dev_caps} <- {significand, base, exponent}
//     let n be Number[@]
//     send {"n": n} to debug
            "step_2": dir.script.block([
                dir.script.let(
                    "n",
                    dir.expression.operation(
                        "Number",
                        dir.expression.message()
                    )
                ),
                dir.script.send(
                    dir.expression.dict([
                        {
                            key: dir.literal.text("n"),
                            value: dir.expression.variable("n")
                        }
                    ]),
                    dir.expression.variable("debug")
                )
            ])
        },
        export: []
    }
};

function event_loop(config, limit) {
    while (true) {
        if (typeof(limit) === "number") {
            if (limit > 0) {
                limit -= 1;
            } else {
                break;
            }
        }
        debugger;
        if (!config.step()) {
            break;
        }
    }
    return limit;
}

function debug_beh(event, _) {
    log("<DEBUG>", event.message);
    return true;
}

function new_boot_beh(ast) {
    return function boot_beh(event, effect) {
        const name = "boot";
        const block = ast.define[name];
        const beh = new_behavior(ast, block);
        return beh(event, effect);
    }
}

function test_dir_crlf(crlf) {
    const theater = chasm.new_theater();
    const config = theater.new_config();
    const boot_beh = new_boot_beh(crlf.ast);
    const a_boot = config.actor_create(boot_beh);
    const a_debug = config.actor_create(debug_beh);
    const message = dir.literal.dict([
        {
            key: dir.literal.text("debug"),
            value: dir.actor(a_debug)
        }
    ]);
    config.actor_send(a_boot, message);
    event_loop(config);
    log(config);
}

if (import.meta.main) {
    log = function log(...args) {
        globalThis.console.log(...args);
    };

    test_dir_crlf(boot_dir);
    test_dir_crlf(dict_dir);
    test_dir_crlf(fib_dir);
    test_dir_crlf(fac_dir);
    test_dir_crlf(cell_dir);
    test_dir_crlf(ratio_dir);
}
