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

let log = function log(/*...args*/) {
    return undefined;
};

//
// Director AST element constructors.
//

const dir_constant = Object.freeze({
    "?": { kind: "value", type: "Null", value: undefined },
    "True": { kind: "value", type: "Boolean", value: true },
    "False": { kind: "value", type: "Boolean", value: false },
    "Null": { kind: "value", type: "Type", value: "Null" },
    "Boolean": { kind: "value", type: "Type", value: "Boolean" },
    "Number": { kind: "value", type: "Type", value: "Number" },
    "Text": { kind: "value", type: "Type", value: "Text" },
    "Dict": { kind: "value", type: "Type", value: "Dict" },
    "List": { kind: "value", type: "Type", value: "List" },
    "Actor": { kind: "value", type: "Type", value: "Actor" },
    "Script": { kind: "value", type: "Type", value: "Script" },
    "Type": { kind: "value", type: "Type", value: "Type" },
    "by_name": function by_name(name) {
        return dir_constant[name];
    }
});

const dir_literal = {
    "number": function literal_number(significand = 0, base = 10, exponent = 0) {
        if (!Number.isSafeInteger(significand)) {
            return dir_constant["?"];
        }
        const value = significand * (base ** exponent);
        return { kind: "value", type: "Number", value, significand, base, exponent };
    },
    "text": function literal_text(value = "") {
        return { kind: "value", type: "Text", value };
    },
    "list": function literal_list(value = []) {
        // `value` is a sequence of Director values.
        return { kind: "value", type: "List", value };
    },
    "dict": function literal_dict(value = []) {
        // `value` is a sequence of `{key, value}` Objects
        // where `key` and `vaule` are Director values.
        return { kind: "value", type: "Dict", value };
    }
};

function dir_actor(address) {
    return { kind: "value", type: "Actor", address };
}

const dir_script = {
    "block": function script_block(block) {
        return { kind: "script", type: "Script", value: block };
    },
    "nothing": function script_nothing() {
        return { kind: "script", type: "Script", value: "nothing" };
    },
    "let": function script_let(name, expr) {
        return { kind: "script", type: "Script", value: "let", name, expr };
    },
    "send": function script_send(message, target) {
        return { kind: "script", type: "Script", value: "send", message, target };
    },
    "become": function script_become(behavior, state) {
        const o = { kind: "script", type: "Script", value: "become", behavior };
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "if/else": function script_if(condition, consequence, alternative = dir_script.nothing ) {
        return { kind: "script", type: "Script", value: "if/else", condition, consequence, alternative };
    },
    "commit": function script_commit() {
        return { kind: "script", type: "Script", value: "commit" };
    },
    "abort": function script_abort(expr) {
        return { kind: "script", type: "Script", value: "abort", expr };
    },
    "do": function script_do(expr) {
        return { kind: "script", type: "Script", value: "do", expr };
    }
};

const dir_expression = {
    "create": function expr_create(behavior, state) {
        const o = { kind: "expression", type: "Actor", value: "create", behavior };
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "self": function expr_self() {
        return { kind: "expression", type: "Actor", value: "@@" };
    },
    "message": function expr_message() {
        return { kind: "expression", type: "Dict", value: "@" };
    },
    "list": function expr_list(elements) {
        return { kind: "expression", type: "List", value: "list", elements };
    },
    "dict": function expr_dict(bindings) {
        return { kind: "expression", type: "Dict", value: "dict", bindings };
    },
    "index": function expr_index(sequence, index) {
        return { kind: "expression", type: "Any", value: "index", sequence, index };
    },
    "operation": function expr_operation(operator, ...exprs) {
        return { kind: "expression", type: "Any", value: "operation", operator, exprs };
    },
    "variable": function expr_variable(name) {
        return { kind: "expression", type: "Any", value: "variable", name };
    }
};

//
// Stand-alone operations on Director data.
//

function equal_op(witness, arg) {
    if (witness.kind !== "value"
    || arg.kind !== "value"
    || dir_constant[witness.type]?.type !== "Type"
    || witness.type !== arg.type) {
        return dir_constant.False;
    }
    if (witness.type === "Actor") {
        if (witness.address !== arg.address) {
            return dir_constant.False;
        }
    } else {
        // FIXME: handle composite values
        if (witness.value !== arg.value) {
            return dir_constant.False;
        }
    }
    return dir_constant.True;
}

function index_op(seq, key) {
    if (seq.kind !== "value" || key.kind !== "value") {
        return dir_constant["?"];
    }
    if (seq.type === "Dict") {
        for (const binding of seq.value) {
            if (equal_op(key, binding.key) === dir_constant.True) {
                return binding.value;
            }
        }
        return dir_constant["?"];
    }
    if (key.type !== "Number" || key.value < 0) {
        return dir_constant["?"];
    }
    if (!Number.isSafeInteger(key.value)) {
        return dir_constant["?"];
    }
    if (seq.type === "List") {
        return seq.value[key.value];
    }
    if (seq.type === "Text") {
        // FIXME: handle surrogate pairs
        const code = seq.value.charCodeAt(key.value);
        return dir_literal.number(code);
    }
    return dir_constant["?"];
}

function join_op(...seqs) {
    if (seqs.length === 0) {
        return dir_literal["?"];
    }
    if (seqs.length === 1) {
        return seqs[0];
    }
    const seq_type = seqs[0].type;
    if (seq_type === "Dict") {
        const value = [];
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                return dir_literal["?"];
            }
            value.push(...arg.value);
        }
        return dir_literal.dict(value);
    }
    if (seq_type === "List") {
        const value = [];
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                return dir_literal["?"];
            }
            value.push(...arg.value);
        }
        return dir_literal.list(value);
    }
    if (seq_type === "Text") {
        let value = "";
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                return dir_literal["?"];
            }
            value = value.concat(arg.value);
        }
        return dir_literal.text(value);
    }
    return dir_constant["?"];
}

//
// Create an actor behavior to execute a Director script.
//
function new_behavior(ast, block, state = dir_literal.dict()) {
    let interpret_operation;  // forward declaration

    function interpret_expression(expr, event, effect) {
        if (expr.kind === "value") {
            return expr;
        }
        if (expr.kind === "expression") {
            if (expr.value === "@@") {
                return event.target;
            }
            if (expr.value === "@") {
                return event.message;
            }
            if (expr.value === "create") {
                const beh = interpret_expression(expr.behavior, event, effect);
                let actor;
                if (expr.state === undefined) {
                    actor = effect.actor_create(new_behavior(ast, beh));
                } else {
                    actor = effect.actor_create(new_behavior(
                        ast,
                        beh,
                        interpret_expression(expr.state, event, effect)
                    ));
                }
                return actor;
            }
            if (expr.value === "list") {
                const seq = expr.elements.map(function interpret(expr) {
                    const element = interpret_expression(expr, event, effect);
                    return element;
                });
                return dir_literal.list(seq);
            }
            if (expr.value === "dict") {
                const seq = expr.bindings.map(function interpret(binding) {
                    const key = interpret_expression(binding.key, event, effect);
                    const value = interpret_expression(binding.value, event, effect);
                    return {key, value};
                });
                return dir_literal.dict(seq);
            }
            if (expr.value === "index") {
                const seq = interpret_expression(expr.sequence, event, effect);
                const key = interpret_expression(expr.index, event, effect);
                return index_op(seq, key);
            }
            if (expr.value === "variable") {
                let value = index_op(state, expr.name);
                if (value === dir_constant["?"]) {
                    value = ast.define[expr.name.value];
                    if (value === undefined) {
                        value = dir_constant["?"];
                    }
                }
                return value;
            }
            if (expr.value === "operation") {
                const iterpret = interpret_operation[expr.operator];
                if (typeof iterpret !== "function") {
                    return dir_constant["?"];
                }
                const value = iterpret(expr.exprs, event, effect);
                return value;
            }
        }
        return dir_constant["?"];
    }

    interpret_operation = {
        "or": function interpret_or(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    return dir_constant["?"];  // Boolean value required
                }
                if (arg === dir_constant.True) {
                    return dir_constant.True;
                }
            }
            return dir_constant.False;
        },
        "and": function interpret_and(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    return dir_constant["?"];  // Boolean value required
                }
                if (arg === dir_constant.False) {
                    return dir_constant.False;
                }
            }
            return dir_constant.True;
        },
        "eq": function interpret_eq(exprs, event, effect) {
            if (exprs.length < 1) {
                return dir_constant["?"];
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (equal_op(witness, arg) !== dir_constant.True) {
                        return dir_constant.False;
                    }
                }
            }
            return dir_constant.True;
        },
        "add": function interpret_add(exprs, event, effect) {
            let n = 0;
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Number") {
                    return dir_constant["?"];  // Number value required
                }
                n += arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                return dir_constant["?"];  // FIXME: support non-Integer results
            }
            return dir_literal.number(n);
        },
        "mul": function interpret_mul(exprs, event, effect) {
            let n = 1;
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Number") {
                    return dir_constant["?"];  // Number value required
                }
                n *= arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                return dir_constant["?"];  // FIXME: support non-Integer results
            }
            return dir_literal.number(n);
        },
        "type_of": function interpret_type_of(exprs, event, effect) {
            if (exprs.length !== 1) {
                return dir_constant["?"];
            }
            const expr = exprs[0];
            const arg = interpret_expression(expr, event, effect);
            const value = dir_constant[arg.type];
            if (value === undefined) {
                return dir_constant["?"];
            }
            return value;
        }
    };

    function interpret_script(event, effect) {
        const script = block.value;
        if (typeof(script.length) !== "number" || script.length < 1) {
            return false;  // block script must be an array
        }
        for (const stmt of script) {
            if (stmt.kind !== "script") {
                return false;  // script element required
            }
            if (stmt.value === "commit") {
                return true;
            }
            if (stmt.value === "abort") {
                return false;  // transaction abort
            }
            if (stmt.value === "nothing") {
                /* no effect */
            } else if (stmt.value === "let") {
                /* assign to actor state */
                const key = stmt.name;
                const value = interpret_expression(stmt.expr, event, effect);
                const binding = dir_literal.dict([{key, value}]);
                state = join_op(binding, state);  // FIXME: should call `prune_op` too...
            } else if (stmt.value === "send") {
                const message = interpret_expression(stmt.message, event, effect);
                const target = interpret_expression(stmt.target, event, effect);
                if (target.kind !== "value" || target.type !== "Actor") {
                    return false;  // target must be an actor
                }
                effect.actor_send(target.address, message);
            } else if (stmt.value === "become") {
                const beh = interpret_expression(stmt.behavior, event, effect);
                let actor;
                if (stmt.state === undefined) {
                    effect.actor_become(new_behavior(ast, beh));
                } else {
                    effect.actor_become(new_behavior(
                        ast,
                        beh,
                        interpret_expression(stmt.state, event, effect)
                    ));
                }
            } else {
                return false;  // unknown script element
            }
        }
        return true;
    }

    return interpret_script;
}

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
    log(event.message);
    return true;
}

// boot:  // {} <- {dev_caps}
//     let debug_dev be @["debug"]
//     let n be 42 * 10
//     send {"answer": n} to debug_dev
//
// export[boot]
const boot_dir = {
    lang: "Director",
    ast: {
        kind: "module",
        import: {},
        define: {
            "boot": dir_script.block([
                dir_script.let(
                    dir_literal.text("debug_dev"),
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("debug")
                    )
                ),
                dir_script.let(
                    dir_literal.text("n"),
                    dir_expression.operation(
                        "mul",
                        dir_literal.number(42),
                        dir_literal.number(10)
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("answer"),
                            value: dir_expression.variable(dir_literal.text("n"))
                        }
                    ]),
                    dir_expression.variable(
                        dir_literal.text("debug_dev")
                    )
                )
            ])
        },
        export: []
    }
};

function test_boot() {
    function boot_beh(event, effect) {
        const ast = boot_dir.ast;
        const name = "boot";
        const block = ast.define[name];
        const beh = new_behavior(ast, block);
        return beh(event, effect);
    }

    const theater = chasm.new_theater();
    const config = theater.new_config();
    const a_boot = config.actor_create(boot_beh);
    const a_debug = config.actor_create(debug_beh);
    const message = dir_literal.dict([
        {
            key: dir_literal.text("debug"),
            value: dir_actor(a_debug)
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

    test_boot();
}
