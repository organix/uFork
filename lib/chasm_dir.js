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
import tokenize from "./dir_tokenize.js";

let log = function log(/*...args*/) {
    return undefined;
};

let warn = function warn(...args) {
    globalThis.console.log("WARNING:", ...args);
};

//
// Director AST element constructors.
//

const DIR_UNDEF = Object.freeze({kind: "value", type: "Null", value: undefined});
const DIR_TRUE = Object.freeze({kind: "value", type: "Boolean", value: true});
const DIR_FALSE = Object.freeze({kind: "value", type: "Boolean", value: false});
const DIR_ZERO = Object.freeze({kind: "value", type: "Number", value: 0, significand: 0, base: 10, exponent: 0});

const dir_constant = Object.freeze({
    "?": DIR_UNDEF,
    "True": DIR_TRUE,
    "False": DIR_FALSE,
    "Null": {kind: "value", type: "Type", value: "Null"},
    "Boolean": {kind: "value", type: "Type", value: "Boolean"},
    "Number": {kind: "value", type: "Type", value: "Number"},
    "Text": {kind: "value", type: "Type", value: "Text"},
    "Dict": {kind: "value", type: "Type", value: "Dict"},
    "List": {kind: "value", type: "Type", value: "List"},
    "Actor": {kind: "value", type: "Type", value: "Actor"},
    "Script": {kind: "value", type: "Type", value: "Script"},
    "Type": {kind: "value", type: "Type", value: "Type"}
});

const dir_literal = {
    "number": function literal_number(significand = 0, base = 10, exponent = 0) {
        if (!Number.isSafeInteger(significand)) {
            return DIR_UNDEF;
        }
        const value = significand * (base ** exponent);
        return {kind: "value", type: "Number", value, significand, base, exponent};
    },
    "text": function literal_text(value = "") {
        return {kind: "value", type: "Text", value};
    },
    "list": function literal_list(value = []) {
        // `value` is a sequence of Director values.
        return {kind: "value", type: "List", value};
    },
    "dict": function literal_dict(value = []) {
        // `value` is a sequence of `{key, value}` Objects
        // where `key` and `value` are Director values.
        return {kind: "value", type: "Dict", value};
    }
};

function dir_actor(address) {
    return {kind: "value", type: "Actor", address};
}

const dir_script = {
    "block": function script_block(block = []) {
        return {kind: "value", type: "Script", value: block};
    },
    "nothing": function script_nothing() {
        return {kind: "statement", type: "Script", value: "nothing"};
    },
    "let": function script_let(name, expr) {
        return {kind: "statement", type: "Script", value: "let", name, expr};
    },
    "send": function script_send(message, target) {
        return {kind: "statement", type: "Script", value: "send", message, target};
    },
    "become": function script_become(behavior, state) {
        const o = {kind: "statement", type: "Script", value: "become", behavior};
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "if/else": function script_if(condition, consequence, alternative = dir_script.block()) {
        return {kind: "statement", type: "Script", value: "if/else", condition, consequence, alternative};
    },
    "commit": function script_commit() {
        return {kind: "statement", type: "Script", value: "commit"};
    },
    "abort": function script_abort(expr) {
        return {kind: "statement", type: "Script", value: "abort", expr};
    },
    "do": function script_do(expr) {
        return {kind: "statement", type: "Script", value: "do", expr};
    }
};

const dir_expression = {
    "create": function expr_create(behavior, state) {
        const o = {kind: "expression", type: "Actor", value: "create", behavior};
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "self": function expr_self() {
        return {kind: "expression", type: "Actor", value: "@@"};
    },
    "message": function expr_message() {
        return {kind: "expression", type: "Dict", value: "@"};
    },
    "list": function expr_list(elements = []) {
        return {kind: "expression", type: "List", value: "list", elements};
    },
    "dict": function expr_dict(bindings = []) {
        return {kind: "expression", type: "Dict", value: "dict", bindings};
    },
    "index": function expr_index(sequence, index) {
        return {kind: "expression", type: "Any", value: "index", sequence, index};
    },
    "operation": function expr_operation(operator, ...exprs) {
        return {kind: "expression", type: "Any", value: "operation", operator, exprs};
    },
    "variable": function expr_variable(name) {
        return {kind: "expression", type: "Any", value: "variable", name};
    }
};

//
// Stand-alone operations on Director data.
//

function equal_op(witness, arg) {
    if (witness?.kind !== "value" || arg?.kind !== "value") {
        return DIR_FALSE;  // Director values required
    }
    if (witness === arg) {
        return DIR_TRUE;  // shortcut for identical objects
    }
    if (dir_constant[witness.type]?.type !== "Type"
    || witness.type !== arg.type) {
        return DIR_FALSE;  // Director type mismatch
    }
    if (witness.type === "Actor") {
        if (witness.address === arg.address) {
            return DIR_TRUE;
        }
    } else {
        if (witness.type === "List") {
            const n = witness.value.length;
            for (i = 0; i < n; ++i) {
                w_value = witness.value[i];
                a_value = arg.value[i];
                if (equal_op(w_value, a_value) !== DIR_TRUE) {
                    return DIR_FALSE;
                }
            }
            return DIR_TRUE;
        }
        if (witness.type === "Dict") {
            w_keys = keys_op(witness);
            a_keys = keys_op(arg);
            if (w_keys.value.length !== a_keys.value.length) {
                return DIR_FALSE;
            }
            for (const key of w_keys.value) {
                w_value = index_op(witness, key);
                a_value = index_op(arg, key);
                if (equal_op(w_value, a_value) !== DIR_TRUE) {
                    return DIR_FALSE;
                }
            }
            return DIR_TRUE;
        }
        if (witness.value === arg.value) {
            return DIR_TRUE;
        }
    }
    return DIR_FALSE;
}

function neg_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = -num.value;
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function floor_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = Math.floor(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function trunc_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = num.value < 0
        ? Math.ceil(num.value)
        : Math.floor(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function ceil_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = Math.ceil(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function min_op(...nums) {
    const args = nums.map((v) =>
        v?.kind === "value" && v.type === "Number"
        ? v.value
        : undefined
    );
    const value = Math.min(...args);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function max_op(...nums) {
    const args = nums.map((v) =>
        v?.kind === "value" && v.type === "Number"
        ? v.value
        : undefined
    );
    const value = Math.max(...args);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function index_op(seq, key) {
    if (seq?.kind !== "value" || key?.kind !== "value") {
        warn("'value' required.", seq, key);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict") {
        for (const binding of seq.value) {
            if (equal_op(key, binding.key) === DIR_TRUE) {
                return binding.value;
            }
        }
        return DIR_UNDEF;
    }
    if (key.type !== "Number" || key.value < 0
    || !Number.isSafeInteger(key.value)) {
        warn("Natural index required.", key);
        return DIR_UNDEF;
    }
    if (seq.type === "List") {
        return seq.value[key.value];
    }
    if (seq.type === "Text") {
        // FIXME: handle surrogate pairs
        const code = seq.value.charCodeAt(key.value);
        return dir_literal.number(code);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function index_of_op(seq, value) {
    if (seq?.kind !== "value" || value?.kind !== "value") {
        warn("'value' required.", seq, value);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict") {
        const i = seq.value.findIndex(
            (binding) => equal_op(binding.value, value) === DIR_TRUE
        );
        if (i >= 0) {
            // FIXME: check `seq.value[i].value === DIR_UNDEF`
            const key = seq.value[i].key;
            const confirm = index_op(seq, key);
            if (confirm !== DIR_UNDEF
            && equal_op(confirm, value) === DIR_TRUE) {
                return key;
            }
        }
        return DIR_UNDEF;
    }
    if (seq.type === "List") {
        const i = seq.value.findIndex(
            (element) => equal_op(element, value) === DIR_TRUE
        );
        if (i >= 0) {
            return dir_literal.number(i);
        }
        return DIR_UNDEF;
    }
    if (seq.type === "Text") {
        if (value.type !== "Number" || value.value < 0
        || !Number.isSafeInteger(value.value)) {
            warn("Codepoint required.", key);
            return DIR_UNDEF;
        }
        const key = String.fromCodePoint(value.value)
        const i = seq.value.indexOf(key);
        if (i >= 0) {
            return dir_literal.number(i);
        }
        return DIR_UNDEF;
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function join_op(...seqs) {
    if (seqs.length === 0) {
        warn("join of nothing.");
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
                warn("join type mismatch.", seq_type, arg.type);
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
                warn("join type mismatch.", seq_type, arg.type);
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
                warn("join type mismatch.", seq_type, arg.type);
                return dir_literal["?"];
            }
            value = value.concat(arg.value);
        }
        return dir_literal.text(value);
    }
    warn("Sequences required.", seqs);
    return DIR_UNDEF;
}

function members_op(dict) {
    if (dict?.kind !== "value" || dict?.type !== "Dict") {
        warn("Dict value required.", dict);
        return DIR_UNDEF;
    }
    const value = dict.value.map((binding) => dir_literal.dict([binding]));
    return dir_literal.list(value);
}

function value_in_array(a, v) {
    const i = a.findIndex(
        (e) => equal_op(e, v) === DIR_TRUE
    );
    return i >= 0;
}
function prune_op(dict) {
    if (dict?.kind !== "value" || dict?.type !== "Dict") {
        warn("Dict value required.", dict);
        return DIR_UNDEF;
    }
    const value = [];
    const included = [];
    const excluded = [];
    for (const binding of dict.value) {
        const key = binding.key;
        if (!value_in_array(included, key)
        && !value_in_array(excluded, key)) {
            if (binding.value === DIR_UNDEF) {
                excluded.push(key);
            } else {
                included.push(key);
                value.push(binding);
            }
        }
    }
    return dir_literal.dict(value);
}

function keys_op(dict) {
    dict = prune_op(dict);
    if (dict === DIR_UNDEF) {
        return DIR_UNDEF;
    }
    const value = dict.value.map((binding) => binding.key);
    return dir_literal.list(value);
}

function length_op(seq) {
    if (seq?.kind !== "value") {
        warn("'value' required.", seq);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict" || seq.type === "List" || seq.type === "Text") {
        const n = seq.value.length;
        return dir_literal.number(n);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function slice_op(seq, from = 0, upto = undefined) {
    const len = length_op(seq);
    if (len === DIR_UNDEF) {
        return DIR_UNDEF;
    }
    if (upto === undefined) {
        upto = len.value;
    }
    // FIXME: additional range checks here...
    if (seq.type === "Dict") {
        const value = seq.value.slice(from, upto);
        return dir_literal.dict(value);
    }
    if (seq.type === "List") {
        const value = seq.value.slice(from, upto);
        return dir_literal.list(value);
    }
    if (seq.type === "Text") {
        const value = seq.value.slice(from, upto);
        return dir_literal.text(value);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

//
// Create an actor behavior to execute a Director script.
//
function new_behavior(ast, block, state = dir_literal.dict()) {
    let interpret_operation;  // forward declaration

    function interpret_expression(expr, event, effect) {
        if (expr?.kind === "value") {
            return expr;
        }
        if (expr?.kind === "expression") {
            if (expr.value === "@@") {
                return dir_actor(event.target);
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
                return dir_actor(addr);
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
                let key = dir_literal.text(expr.name);
                let value = index_op(state, key);
                if (value === DIR_UNDEF) {
                    value = ast.define[expr.name];
                    if (value === undefined) {
                        warn("undefined variable.", expr.name);
                        value = DIR_UNDEF;
                    }
                }
                return value;
            }
            if (expr.value === "operation") {
                const iterpret = interpret_operation[expr.operator];
                if (typeof iterpret !== "function") {
                    warn("undefined operation.", expr.operator);
                    return DIR_UNDEF;
                }
                const value = iterpret(expr.exprs, event, effect);
                return value;
            }
        }
        warn("'expression' or 'value' required.", expr);
        return DIR_UNDEF;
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
            return DIR_UNDEF;
        },
        "Boolean": function interpret_Boolean(exprs, event, effect) {
            if (exprs.length === 0) {
                return DIR_FALSE;
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return DIR_FALSE;
            }
            if (arg.type === "Boolean") {
                return arg;
            }
            if (arg.type === "Number") {
                if (arg.value === 0) {
                    return DIR_FALSE;
                }
                return DIR_TRUE;
            }
            if (arg.type === "Text"
            || arg.type === "List"
            || arg.type === "Dict") {
                if (arg.value.length === 0) {
                    return DIR_FALSE;
                }
                return DIR_TRUE;
            }
            return DIR_UNDEF;
        },
        "Number": function interpret_Number(exprs, event, effect) {
            if (exprs.length === 0) {
                return DIR_ZERO;
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return DIR_ZERO;
            }
            if (arg.type === "Boolean") {
                if (arg.value) {
                    return dir_literal.number(1)
                }
                return DIR_ZERO;
            }
            if (arg.type === "Number") {
                return arg;
            }
            if (arg.type === "Text") {
                const tokens = tokenize(arg.value);
                const token = tokens[0];
                if (token?.kind !== "number" || token?.context === "error") {
                    return DIR_UNDEF;
                }
                return dir_literal.number(token.significand, token.base, token.exponent);
            }
            if (arg.type === "Dict") {
                let significand = 0;
                let base = 10;
                let exponent = 0;
                const s = index_op(arg, dir_literal.text("significand"));
                if (s.type === "Number") {
                    significand = s.value;
                } else {
                    warn("`significand` required.", arg);
                    return DIR_UNDEF;
                }
                const b = index_op(arg, dir_literal.text("base"));
                if (b.type === "Number") {
                    base = b.value;
                }
                const e = index_op(arg, dir_literal.text("exponent"));
                if (e.type === "Number") {
                    exponent = e.value;
                }
                return dir_literal.number(significand, base, exponent);
            }
            return DIR_UNDEF;
        },
        "Text": function interpret_Text(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir_literal.text();
            }
            if (exprs.length !== 1) {
                warn("0 or 1 argument(s) required.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg.type === "Null") {
                return dir_literal.text("?");
            }
            if (arg.type === "Boolean") {
                if (arg.value) {
                    return dir_literal.text("True");
                }
                return dir_literal.text("False");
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
                    return dir_literal.text(`${sign}${magnitude}:${base}`);
                }
                const based = magnitude.toString(base);
                if (exponent !== 0) {
                    return dir_literal.text(`${sign}${base}^${exponent}#${based}`);
                }
                if (base !== 10) {
                    return dir_literal.text(`${sign}${base}#${based}`);
                }
                return dir_literal.text(`${sign}${based}`);
            }
            if (arg.type === "Text") {
                return arg;
            }
            if (arg.type === "Type") {
                return dir_literal.text(arg.value);
            }
            return DIR_UNDEF;
        },
        "List": function interpret_List(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return DIR_UNDEF;
            }
            return dir_literal.list(args);
        },
        "Dict": function interpret_Dict(exprs, event, effect) {
            if (exprs.length === 0) {
                return dir_literal.dict();
            }
            if (exprs.length === 1) {
                const arg = interpret_expression(exprs[0], event, effect);
                if (arg.type === "Number") {
                    return dir_literal.dict([
                        {
                            key: dir_literal.text("significand"),
                            value: dir_literal.number(arg.significand)
                        },
                        {
                            key: dir_literal.text("base"),
                            value: dir_literal.number(arg.base)
                        },
                        {
                            key: dir_literal.text("exponent"),
                            value: dir_literal.number(arg.exponent)
                        }
                    ]);
                }
            }
            warn("No conversion to Dict.", exprs);
            return DIR_UNDEF;
        },
        "Actor": function interpret_Actor(exprs, event, effect) {
            warn("No conversion to Actor.", exprs);
            return DIR_UNDEF;
        },
        "Script": function interpret_Script(exprs, event, effect) {
            warn("No conversion to Script.", exprs);
            return DIR_UNDEF;
        },
        "Type": function interpret_Type(exprs, event, effect) {
            if (exprs.length === 1) {
                const arg = interpret_expression(exprs[0], event, effect);
                if (arg.type === "Text") {
                    const value = dir_constant[arg.value];
                    if (value?.type === "Type") {
                        return value;
                    }
                }
            }
            return DIR_UNDEF;
        },
        "not": function interpret_not(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("not[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            if (arg === DIR_FALSE) {
                return DIR_TRUE;
            }
            if (arg === DIR_TRUE) {
                return DIR_FALSE;
            }
            warn("Boolean value required.", arg);
            return DIR_UNDEF;  // Boolean value required
        },
        "or": function interpret_or(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    warn("Boolean value required.", arg);
                    return DIR_UNDEF;  // Boolean value required
                }
                if (arg === DIR_TRUE) {
                    return DIR_TRUE;
                }
            }
            return DIR_FALSE;
        },
        "and": function interpret_and(exprs, event, effect) {
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Boolean") {
                    warn("Boolean value required.", arg);
                    return DIR_UNDEF;  // Boolean value required
                }
                if (arg === DIR_FALSE) {
                    return DIR_FALSE;
                }
            }
            return DIR_TRUE;
        },
        "eq": function interpret_eq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("eq of nothing.");
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (equal_op(witness, arg) !== DIR_TRUE) {
                        return DIR_FALSE;
                    }
                }
            }
            return DIR_TRUE;
        },
        "neq": function interpret_neq(exprs, event, effect) {
            if (exprs.length !== 2) {
                warn("neq[] requires exactly 2 arguments.", exprs);
                return DIR_UNDEF;
            }
            const witness = interpret_expression(exprs[0], event, effect);
            const arg = interpret_expression(exprs[1], event, effect);
            if (equal_op(witness, arg) === DIR_TRUE) {
                return DIR_FALSE;
            }
            return DIR_TRUE;
        },
        "lt": function interpret_lt(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("lt of nothing.");
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return DIR_UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return DIR_UNDEF;  // Number value required
                    }
                    if (witness.value < arg.value) {
                        witness = arg;
                    } else {
                        return DIR_FALSE;
                    }
                }
            }
            return DIR_TRUE;
        },
        "leq": function interpret_leq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("leq of nothing.");
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return DIR_UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return DIR_UNDEF;  // Number value required
                    }
                    if (witness.value <= arg.value) {
                        witness = arg;
                    } else {
                        return DIR_FALSE;
                    }
                }
            }
            return DIR_TRUE;
        },
        "gt": function interpret_gt(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("gt of nothing.");
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return DIR_UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return DIR_UNDEF;  // Number value required
                    }
                    if (witness.value > arg.value) {
                        witness = arg;
                    } else {
                        return DIR_FALSE;
                    }
                }
            }
            return DIR_TRUE;
        },
        "geq": function interpret_geq(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("geq of nothing.");
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return DIR_UNDEF;  // Number value required
                    }
                } else {
                    // compare arg to witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return DIR_UNDEF;  // Number value required
                    }
                    if (witness.value >= arg.value) {
                        witness = arg;
                    } else {
                        return DIR_FALSE;
                    }
                }
            }
            return DIR_TRUE;
        },
        "neg": function interpret_neg(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("neg[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return neg_op(arg);
        },
        "add": function interpret_add(exprs, event, effect) {
            let n = 0;
            for (const expr of exprs) {
                const arg = interpret_expression(expr, event, effect);
                if (arg.type !== "Number") {
                    warn("Number value required.", arg);
                    return DIR_UNDEF;  // Number value required
                }
                n += arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                warn("Integer required.", n);
                return DIR_UNDEF;  // FIXME: support non-Integer results
            }
            return dir_literal.number(n);
        },
        "sub": function interpret_sub(exprs, event, effect) {
            if (exprs.length < 1) {
                warn("sub of nothing.");
                // FIXME: should this be `DIR_ZERO`
                return DIR_UNDEF;
            }
            let witness = undefined;
            for (const expr of exprs) {
                if (witness === undefined) {
                    // init witness
                    witness = interpret_expression(expr, event, effect);
                    if (witness.type !== "Number") {
                        warn("Number value required.", witness);
                        return DIR_UNDEF;  // Number value required
                    }
                    if (exprs.length < 2) {
                        return neg_op(witness);
                    }
                } else {
                    // subtract arg from witness
                    const arg = interpret_expression(expr, event, effect);
                    if (arg.type !== "Number") {
                        warn("Number value required.", arg);
                        return DIR_UNDEF;  // Number value required
                    }
                    witness = dir_literal.number(witness.value - arg.value);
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
                    return DIR_UNDEF;  // Number value required
                }
                n *= arg.value;
            }
            if (!Number.isSafeInteger(n)) {
                warn("Integer required.", n);
                return DIR_UNDEF;  // FIXME: support non-Integer results
            }
            return dir_literal.number(n);
        },
        "floor": function interpret_floor(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("floor[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return floor_op(arg);
        },
        "trunc": function interpret_trunc(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("trunc[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return trunc_op(arg);
        },
        "ceil": function interpret_ceil(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("ceil[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return ceil_op(arg);
        },
        "min": function interpret_min(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return DIR_UNDEF;
            }
            return min_op(...args);
        },
        "max": function interpret_max(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return DIR_UNDEF;
            }
            return max_op(...args);
        },
        "join": function interpret_join(exprs, event, effect) {
            const args = interpret_args(exprs, event, effect);
            if (args === undefined) {
                return DIR_UNDEF;
            }
            return join_op(...args);
        },
        "members": function interpret_members(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("members[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return members_op(arg);
        },
        "keys": function interpret_keys(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("keys[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return keys_op(arg);
        },
        "prune": function interpret_prune(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("prune[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return prune_op(arg);
        },
        "slice": function interpret_slice(exprs, event, effect) {
            if (exprs.length !== 2 && exprs.length !== 3) {
                warn("slice[] requires 2 or 3 argument.", exprs);
                return DIR_UNDEF;
            }
            const seq = interpret_expression(exprs[0], event, effect);
            const from = interpret_expression(exprs[1], event, effect);
            if (from.type !== "Number" || from.value < 0
            || !Number.isSafeInteger(from.value)) {
                warn("Natural slice.from index required.", from);
                return DIR_UNDEF;
            }
            if (exprs.length === 2) {
                return slice_op(seq, from.value);
            }
            const upto = interpret_expression(exprs[2], event, effect);
            if (upto.type !== "Number" || upto.value < 0
            || !Number.isSafeInteger(upto.value)) {
                warn("Natural slice.upto index required.", upto);
                return DIR_UNDEF;
            }
            return slice_op(seq, from.value, upto.value);
        },
        "length": function interpret_length(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("length[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const arg = interpret_expression(exprs[0], event, effect);
            return length_op(arg);
        },
        "index_of": function interpret_index_of(exprs, event, effect) {
            if (exprs.length !== 2) {
                warn("index_of[] requires exactly 2 arguments.", exprs);
                return DIR_UNDEF;
            }
            const seq = interpret_expression(exprs[0], event, effect);
            const value = interpret_expression(exprs[1], event, effect);
            return index_of_op(seq, value);
        },
        "type_of": function interpret_type_of(exprs, event, effect) {
            if (exprs.length !== 1) {
                warn("type_of[] requires exactly 1 argument.", exprs);
                return DIR_UNDEF;
            }
            const expr = exprs[0];
            const arg = interpret_expression(expr, event, effect);
            const value = dir_constant[arg.type];
            if (value === undefined) {
                warn("type_of[] not defined for", arg);
                return DIR_UNDEF;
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
                const key = dir_literal.text(stmt.name);
                const value = interpret_expression(stmt.expr, event, effect);
                const binding = dir_literal.dict([{key, value}]);
                state = join_op(binding, state);  // FIXME: should call `prune_op` too?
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
                if (cond === DIR_TRUE) {
                    const block = interpret_expression(stmt.consequence, event, effect);
                    if (!interpret_block(block, event, effect)) {
                        return false;  // block failed
                    }
                } else if (cond === DIR_FALSE) {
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
        state = prune_op(state);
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
            "boot": dir_script.block([
                dir_script.let(
                    "debug_dev",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("debug")
                    )
                ),
                dir_script.let(
                    "n",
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
                            value: dir_expression.variable("n")
                        }
                    ]),
                    dir_expression.variable("debug_dev")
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
            "boot": dir_script.block([
                dir_script.let(
                    "cust",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("debug")
                    )
                ),
                dir_script.let(
                    "d",
                    dir_expression.operation("join",
                        dir_expression.dict([
                            {
                                key: dir_literal.text("foo"),
                                value: DIR_UNDEF
                            },
                            {
                                key: dir_literal.number(42),
                                value: DIR_FALSE
                            }
                        ]),
                        dir_literal.dict([]),
                        dir_literal.dict([
                            {
                                key: dir_literal.text("bar"),
                                value: dir_literal.number(144)
                            },
                            {
                                key: dir_literal.text("foo"),
                                value: dir_literal.number(-1)
                            },
                            {
                                key: dir_literal.number(42),
                                value: DIR_TRUE
                            }
                        ])
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("d"),
                            value: dir_expression.variable("d")
                        },
                        {
                            key: dir_literal.text("length[d]"),
                            value: dir_expression.operation("length",
                                dir_expression.variable("d")
                            )
                        },
                        {
                            key: dir_literal.text("slice[d,2,4]"),
                            value: dir_expression.operation("slice",
                                dir_expression.variable("d"),
                                dir_literal.number(2),
                                dir_literal.number(4)
                            )
                        }
                    ]),
                    dir_expression.variable("cust")
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("members[d]"),
                            value: dir_expression.operation("members",
                                dir_expression.variable("d")
                            )
                        }
                    ]),
                    dir_expression.variable("cust")
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("prune[d]"),
                            value: dir_expression.operation("prune",
                                dir_expression.variable("d")
                            )
                        }
                    ]),
                    dir_expression.variable("cust")
                ),
                dir_script.let(
                    "k",
                    dir_expression.operation("keys",
                        dir_expression.variable("d")
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("k=keys[d]"),
                            value: dir_expression.variable("k")
                        },
                        {
                            key: dir_literal.text("length[k]"),
                            value: dir_expression.operation("length",
                                dir_expression.variable("k")
                            )
                        }
                    ]),
                    dir_expression.variable("cust")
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
            "fac_svc": dir_script.block([
                dir_script.let(
                    "n",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("n")
                    )
                ),
                dir_script["if/else"](
                    dir_expression.operation("gt",
                        dir_expression.variable("n"),
                        dir_literal.number(1)
                    ),
                    dir_script.block([  // consequence
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("n"),
                                    value: dir_expression.variable("n")
                                }
                            ]),
                            dir_expression.create(
                                dir_expression.variable("ifac_beh"),
                                dir_expression.dict([
                                    {
                                        key: dir_literal.text("cust"),
                                        value: dir_expression.index(
                                            dir_expression.message(),
                                            dir_literal.text("cust")
                                        )
                                    },
                                    {
                                        key: dir_literal.text("value"),
                                        value: dir_expression.variable("n")
                                    }
                                ])
                            )
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script["if/else"](
                            dir_expression.operation("type_of",
                                dir_expression.variable("n")
                            ),
                            dir_script.block([  // consequence
                                dir_script.send(
                                    dir_expression.dict([
                                        {
                                            key: dir_literal.text("value"),
                                            value: dir_literal.number(1)
                                        }
                                    ]),
                                    dir_expression.index(
                                        dir_expression.message(),
                                        dir_literal.text("cust")
                                    )
                                )
                            ]),
                            dir_script.block([  // alternative
                                dir_script.send(
                                    dir_expression.dict([
                                        {
                                            key: dir_literal.text("value"),
                                            value: DIR_UNDEF
                                        }
                                    ]),
                                    dir_expression.index(
                                        dir_expression.message(),
                                        dir_literal.text("cust")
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
            "ifac_beh": dir_script.block([
                dir_script.let(
                    "n",
                    dir_expression.operation("sub",
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("n")
                        ),
                        dir_literal.number(1)
                    )
                ),
                dir_script["if/else"](
                    dir_expression.operation("gt",
                        dir_expression.variable("n"),
                        dir_literal.number(1)
                    ),
                    dir_script.block([  // consequence
                        dir_script.let(
                            "value",
                            dir_expression.operation("mul",
                                dir_expression.variable("value"),
                                dir_expression.variable("n")
                            )
                        ),
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("n"),
                                    value: dir_expression.variable("n")
                                }
                            ]),
                            dir_expression.self()
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("value"),
                                    value: dir_expression.variable("value")
                                }
                            ]),
                            dir_expression.variable("cust")
                        )
                    ])
                )
            ]),
// boot:  // {} <- {dev_caps}
//     let fac be create fac_svc
//     send {"cust": @.debug, "n": 6} to fac  // => 720
            "boot": dir_script.block([
                dir_script.let(
                    "fac",
                    dir_expression.create(
                        dir_expression.variable("fac_svc")
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("cust"),
                            value: dir_expression.index(
                                dir_expression.message(),
                                dir_literal.text("debug")
                            )
                        },
                        {
                            key: dir_literal.text("n"),
                            value: dir_literal.number(6)
                        }
                    ]),
                    dir_expression.variable("fac")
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
            "fib_svc": dir_script.block([
                dir_script["if/else"](
                    dir_expression.operation("gt",
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("n")
                        ),
                        dir_literal.number(1)
                    ),
                    dir_script.block([  // consequence
                        dir_script.let(
                            "k_fib",
                            dir_expression.create(
                                dir_expression.variable("fib_k0"),
                                dir_expression.dict([
                                    {
                                        key: dir_literal.text("cust"),
                                        value: dir_expression.index(
                                            dir_expression.message(),
                                            dir_literal.text("cust")
                                        )
                                    }
                                ])
                            )
                        ),
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("cust"),
                                    value: dir_expression.variable("k_fib")
                                },
                                {
                                    key: dir_literal.text("n"),
                                    value: dir_expression.operation("sub",
                                        dir_expression.index(
                                            dir_expression.message(),
                                            dir_literal.text("n")
                                        ),
                                        dir_literal.number(1)
                                    )
                                }
                            ]),
                            dir_expression.self()
                        ),
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("cust"),
                                    value: dir_expression.variable("k_fib")
                                },
                                {
                                    key: dir_literal.text("n"),
                                    value: dir_expression.operation("sub",
                                        dir_expression.index(
                                            dir_expression.message(),
                                            dir_literal.text("n")
                                        ),
                                        dir_literal.number(2)
                                    )
                                }
                            ]),
                            dir_expression.create(
                                dir_expression.variable("fib_svc"),
                                dir_expression.dict([])
                            )
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("value"),
                                    value: dir_expression.index(
                                        dir_expression.message(),
                                        dir_literal.text("n")
                                    )
                                }
                            ]),
                            dir_expression.index(
                                dir_expression.message(),
                                dir_literal.text("cust")
                            )
                        )
                    ])
                )
            ]),
// fib_k0:  // {"cust"} <- {"value"}
//     let value be @.value
//     become fib_k1
            "fib_k0": dir_script.block([
                dir_script.let(
                    "value",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("value")
                    )
                ),
                dir_script.become(
                    dir_expression.variable("fib_k1")
                )
            ]),
// fib_k1:  // {"cust", "value"} <- {"value"}
//     send {"value": (value + @.value)} to cust
            "fib_k1": dir_script.block([
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("value"),
                            value: dir_expression.operation("add",
                                dir_expression.variable("value"),
                                dir_expression.index(
                                    dir_expression.message(),
                                    dir_literal.text("value")
                                )
                            )
                        }
                    ]),
                    dir_expression.variable("cust")
                )
            ]),
// boot:  // {} <- {dev_caps}
//     let debug_dev be @["debug"]
//     let fib be create fib_svc
//     send {"cust": debug_dev, "n": 6} to fib  // => 8
            "boot": dir_script.block([
                dir_script.let(
                    "debug_dev",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("debug")
                    )
                ),
                dir_script.let(
                    "fib",
                    dir_expression.create(
                        dir_expression.variable("fib_svc")
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("cust"),
                            value: dir_expression.variable("debug_dev")
                        },
                        {
                            key: dir_literal.text("n"),
                            value: dir_literal.number(6)
                        }
                    ]),
                    dir_expression.variable("fib")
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
            "cell_beh": dir_script.block([
                dir_script.let(
                    "method",
                    dir_expression.index(
                        dir_expression.dict([
                            {
                                key: dir_literal.text("read"),
                                value: dir_expression.variable("cell_read")
                            },
                            {
                                key: dir_literal.text("write"),
                                value: dir_expression.variable("cell_write")
                            },
                            {
                                key: dir_literal.text("CAS"),
                                value: dir_expression.variable("cell_CAS")
                            }
                        ]),
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("req")
                        )
                    )
                ),
                dir_script["if/else"](
                    dir_expression.operation("neq",
                        dir_expression.operation("type_of",
                            dir_expression.variable("method")
                        ),
                        dir_constant.Script
                    ),
                    dir_script.block([  // consequence
                        dir_script.abort(
                            dir_expression.operation("join",
                                dir_literal.text("Unknown method: "),
                                dir_expression.operation("Text",
                                    dir_expression.index(
                                        dir_expression.message(),
                                        dir_literal.text("req")
                                    )
                                )
                            )
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.nothing()
                    ])
                ),
                dir_script.do(
                    dir_expression.variable("method")
                )
            ]),
// cell_read:  // {"value"} <- {"cust", "req": "read"}
//     send {"value": value} to @.cust
            "cell_read": dir_script.block([
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("value"),
                            value: dir_expression.variable("value")
                        }
                    ]),
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("cust")
                    )
                )
            ]),
// cell_write:  // {"value"} <- {"cust", "req": "write", "new_value"}
//     let value be @.new_value
//     send {"sync": @@} to @.cust
            "cell_write": dir_script.block([
                dir_script.let(
                    "value",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("new_value")
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("sync"),
                            value: dir_expression.self()
                        }
                    ]),
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("cust")
                    )
                )
            ]),
// cell_CAS:  // {"value"} <- {"cust", "req": "CAS", "old_value", "new_value"}
//     do cell_read
//     if value == @.old_value
//         let value be @.new_value
            "cell_CAS": dir_script.block([
                dir_script.do(
                    dir_expression.variable("cell_read")
                ),
                dir_script["if/else"](
                    dir_expression.operation("eq",
                        dir_expression.variable("value"),
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("old_value")
                        )
                    ),
                    dir_script.block([  // consequence
                        dir_script.let(
                            "value",
                            dir_expression.index(
                                dir_expression.message(),
                                dir_literal.text("new_value")
                            )
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.nothing()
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
            "cell_add_beh": dir_script.block([
                dir_script["if/else"](
                    dir_expression.operation("neq",
                        dir_expression.variable("old_value"),
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("value")
                        )
                    ),
                    dir_script.block([  // consequence
                        dir_script.let(
                            "old_value",
                            dir_expression.index(
                                dir_expression.message(),
                                dir_literal.text("value")
                            )
                        ),
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("cust"),
                                    value: dir_expression.self()
                                },
                                {
                                    key: dir_literal.text("req"),
                                    value: dir_literal.text("CAS")
                                },
                                {
                                    key: dir_literal.text("old_value"),
                                    value: dir_expression.variable("old_value")
                                },
                                {
                                    key: dir_literal.text("new_value"),
                                    value: dir_expression.operation("add",
                                        dir_expression.variable("old_value"),
                                        dir_expression.variable("amount")
                                    )
                                }
                            ]),
                            dir_expression.variable("cell")
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.nothing()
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
            "delay_beh": dir_script.block([
                dir_script["if/else"](
                    dir_expression.operation("gt",
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("delay")
                        ),
                        dir_literal.number(0)
                    ),
                    dir_script.block([  // consequence
                        dir_script.send(
                            dir_expression.dict([
                                {
                                    key: dir_literal.text("delay"),
                                    value: dir_expression.operation("sub",
                                        dir_expression.index(
                                            dir_expression.message(),
                                            dir_literal.text("delay")
                                        ),
                                        dir_literal.number(1)
                                    )
                                }
                            ]),
                            dir_expression.self()
                        )
                    ]),
                    dir_script.block([  // alternative
                        dir_script.send(
                            dir_expression.variable("message"),
                            dir_expression.variable("target")
                        ),
                        dir_script.become(
                            dir_script.block([
                                dir_script.nothing()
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
            "boot": dir_script.block([
                dir_script.let(
                    "debug_dev",
                    dir_expression.index(
                        dir_expression.message(),
                        dir_literal.text("debug")
                    )
                ),
                dir_script.let(
                    "cell",
                    dir_expression.create(
                        dir_expression.variable("cell_beh"),
                        dir_expression.dict([
                            {
                                key: dir_literal.text("value"),
                                value: dir_literal.number(0)
                            },
                        ])
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("value"),
                            value: dir_literal.number(0)
                        },
                    ]),
                    dir_expression.create(
                        dir_expression.variable("cell_add_beh"),
                        dir_expression.dict([
                            {
                                key: dir_literal.text("amount"),
                                value: dir_literal.number(1)
                            },
                            {
                                key: dir_literal.text("cell"),
                                value: dir_expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("value"),
                            value: dir_literal.number(0)
                        },
                    ]),
                    dir_expression.create(
                        dir_expression.variable("cell_add_beh"),
                        dir_expression.dict([
                            {
                                key: dir_literal.text("amount"),
                                value: dir_literal.number(10)
                            },
                            {
                                key: dir_literal.text("cell"),
                                value: dir_expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("value"),
                            value: dir_literal.number(0)
                        },
                    ]),
                    dir_expression.create(
                        dir_expression.variable("cell_add_beh"),
                        dir_expression.dict([
                            {
                                key: dir_literal.text("amount"),
                                value: dir_literal.number(100)
                            },
                            {
                                key: dir_literal.text("cell"),
                                value: dir_expression.variable("cell")
                            }
                        ])
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("delay"),
                            value: dir_literal.number(12)
                        }
                    ]),
                    dir_expression.create(
                        dir_expression.variable("delay_beh"),
                        dir_expression.dict([
                            {
                                key: dir_literal.text("target"),
                                value: dir_expression.variable("cell")
                            },
                            {
                                key: dir_literal.text("message"),
                                value: dir_expression.dict([
                                    {
                                        key: dir_literal.text("cust"),
                                        value: dir_expression.variable("debug_dev")
                                    },
                                    {
                                        key: dir_literal.text("req"),
                                        value: dir_literal.text("read")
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
            "boot": dir_script.block([
                dir_script.let(
                    "n",
                    dir_expression.operation(
                        "Number",
                        dir_literal.text("5:8")
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("n"),
                            value: dir_expression.variable("n")
                        }
                    ]),
                    dir_expression.self()
                ),
                dir_script.become(
                    dir_expression.variable("step_1"),
                    dir_expression.message(),
                )
            ]),
// step_1:  // {dev_caps} <- {n}
//     send Dict[@.n] to @@
//     become step_2
            "step_1": dir_script.block([
                dir_script.send(
                    dir_expression.operation("Dict",
                        dir_expression.index(
                            dir_expression.message(),
                            dir_literal.text("n")
                        ),
                    ),
                    dir_expression.self()
                ),
                dir_script.become(
                    dir_expression.variable("step_2")
                )
            ]),
// step_2:  // {dev_caps} <- {significand, base, exponent}
//     let n be Number[@]
//     send {"n": n} to debug
            "step_2": dir_script.block([
                dir_script.let(
                    "n",
                    dir_expression.operation(
                        "Number",
                        dir_expression.message()
                    )
                ),
                dir_script.send(
                    dir_expression.dict([
                        {
                            key: dir_literal.text("n"),
                            value: dir_expression.variable("n")
                        }
                    ]),
                    dir_expression.variable("debug")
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

function test_dir_ast(dir) {
    const theater = chasm.new_theater();
    const config = theater.new_config();
    const boot_beh = new_boot_beh(dir.ast);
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

    // test_dir_ast(boot_dir);
    // test_dir_ast(dict_dir);
    // test_dir_ast(fib_dir);
    // test_dir_ast(fac_dir);
    // test_dir_ast(cell_dir);
    test_dir_ast(ratio_dir);
}
