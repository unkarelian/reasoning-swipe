## Setup

1. Navigate to your Chat Completion settings
2. Find the "Assistant Prefill" field
3. Add the macro `{{prefillReasoning}}` to this field
4. You can place it anywhere in the prefill, for example:
   ```
   {{prefillReasoning}} 
   ```

## Usage

### Basic Command
```
/swipe-with-reasoning
```
or use the shorter aliases:
```
/reasoning-swipe
/rswipe
```

This will:
1. Extract the reasoning from the last message
2. Format it with the configured prefix/suffix
3. Set it as the ephemeral prefill content
4. Trigger a new swipe
5. Clear the prefill after generation starts

### Options

- **raw**: Skip formatting and use raw reasoning content
  ```
  /rswipe raw=true
  ```

- **quiet**: Suppress the notification toast
  ```
  /rswipe quiet=true
  ```


